# ruff: noqa: S101  (a check script: each assert is a check)
"""Check that the Redis server of the native stack does what Vaultstream needs.

    backend/.venv/Scripts/python.exe scripts/native/redis_check.py [redis://127.0.0.1:6379]

Exercises, against the real server, the commands each library uses:
  * django-redis cache and the analytics/usage buffers: SET/GET/MGET/DEL, INCR, EXPIRE, RPUSH,
    MULTI/EXEC with LRANGE+LTRIM, HINCRBY, RENAME, HGETALL;
  * the API rate limiter: EVALSHA/EVAL of its Lua token bucket (TIME, HMGET, HSET, PEXPIRE);
  * channels_redis (core layer): its Lua scripts, ZADD/ZCOUNT/ZPOPMIN/BZPOPMIN, groups, two layer
    instances standing in for two processes;
  * Celery's Redis broker and result backend: a round trip through kombu, plus PUBLISH/SUBSCRIBE.

It also checks blocking pops under contention (BRPOP on several keys while another client
waits on them), which is how a Celery worker listens for jobs. Garnet, tried first, failed this.

Prints one line per check and exits non-zero if any fails.
"""

from __future__ import annotations

import asyncio
import sys
import time
import uuid
from collections.abc import Callable
from typing import Any

import redis

URL = (
    sys.argv[2]
    if sys.argv[1:2] == ["--worker"]
    else (sys.argv[1:] or ["redis://127.0.0.1:6379"])[0]
)
failures: list[str] = []


def check(name: str, fn: Callable[[], object]) -> None:
    try:
        fn()
    except Exception as exc:
        failures.append(name)
        print(f"FAIL  {name}: {exc.__class__.__name__}: {exc}")
    else:
        print(f"ok    {name}")


def db(n: int) -> redis.Redis:
    return redis.Redis.from_url(f"{URL.rstrip('/')}/{n}")


def basics() -> None:
    r = db(0)
    k = f"check:{uuid.uuid4().hex}"
    assert r.set(k, b"1", ex=30)
    assert r.get(k) == b"1"
    assert r.incr(k) == 2
    assert r.mget([k, k + "x"]) == [b"2", None]
    assert r.ttl(k) > 0
    assert r.delete(k) == 1


def databases() -> None:
    k = f"check:db:{uuid.uuid4().hex}"
    db(1).set(k, "one", ex=30)
    assert db(2).get(k) is None, "SELECT does not separate databases"
    assert db(1).get(k) == b"one"
    db(1).delete(k)


def buffers() -> None:
    r = db(0)
    k = f"check:list:{uuid.uuid4().hex}"
    r.rpush(k, "a", "b", "c")
    pipe = r.pipeline(transaction=True)
    pipe.lrange(k, 0, 1)
    pipe.ltrim(k, 2, -1)
    got, _ = pipe.execute()
    assert got == [b"a", b"b"]
    assert r.llen(k) == 1
    h = f"check:hash:{uuid.uuid4().hex}"
    pipe = r.pipeline(transaction=False)
    pipe.hincrby(h, "x", 2)
    pipe.hincrby(h, "x", 3)
    pipe.execute()
    r.rename(h, h + ":taken")
    assert r.hgetall(h + ":taken") == {b"x": b"5"}
    r.delete(k, h + ":taken")


def lua_bucket() -> None:
    import os
    from pathlib import Path

    import django

    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")
    django.setup()
    from apps.developers.ratelimit import LUA

    r = db(0)
    script = r.register_script(LUA)
    key = f"check:bucket:{uuid.uuid4().hex}"
    results = [int(script(keys=[key], args=[1 / 60, 3])[0]) for _ in range(4)]
    assert results == [1, 1, 1, 0], results
    r.delete(key)


def channels_layer() -> None:
    from channels_redis.core import RedisChannelLayer

    async def go() -> None:
        hosts = [f"{URL.rstrip('/')}/3"]
        a = RedisChannelLayer(hosts=hosts, capacity=1500, expiry=30)
        b = RedisChannelLayer(hosts=hosts, capacity=1500, expiry=30)
        group = f"check-{uuid.uuid4().hex[:8]}"
        receiver = await b.new_channel()
        await b.group_add(group, receiver)
        await a.group_send(group, {"type": "video.progress", "n": 1})
        got = await asyncio.wait_for(b.receive(receiver), 5)
        assert got == {"type": "video.progress", "n": 1}, got
        direct = await b.new_channel()
        await a.send(direct, {"type": "x", "n": 2})
        assert (await asyncio.wait_for(b.receive(direct), 5))["n"] == 2
        await b.group_discard(group, receiver)
        await a.flush()
        await b.flush()

    asyncio.run(go())


def kombu_broker() -> None:
    from kombu import Connection

    with Connection(f"{URL.rstrip('/')}/1") as conn:
        q = conn.SimpleQueue(f"check-{uuid.uuid4().hex[:8]}")
        q.put({"hello": "world"})
        msg = q.get(timeout=5)
        assert msg.payload == {"hello": "world"}
        msg.ack()
        q.clear()
        q.close()


def pubsub() -> None:
    r = db(2)
    p = r.pubsub()
    channel = f"check-{uuid.uuid4().hex[:8]}"
    p.subscribe(channel)
    p.get_message(timeout=2)  # subscribe confirmation
    r.publish(channel, "hi")
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        m = p.get_message(timeout=1)
        if m and m["type"] == "message":
            assert m["data"] == b"hi"
            p.close()
            return
    raise AssertionError("no message")


def contended_brpop() -> None:
    """A worker waits on several queues with short BRPOP timeouts (as kombu does) while another
    client pushes; every pushed job must come out, and a second BRPOP must not hang."""
    import threading

    keys = [f"check:q{i}:{uuid.uuid4().hex[:6]}" for i in range(4)]
    got: list[bytes] = []
    stop = threading.Event()

    def waiter() -> None:
        r = db(1)
        while not stop.is_set():
            item = r.brpop(keys, timeout=1)
            if item:
                got.append(item[1])

    thread = threading.Thread(target=waiter, daemon=True)
    thread.start()
    time.sleep(2.5)  # let a couple of BRPOP timeouts expire first
    pusher = db(1)
    for i in range(20):
        pusher.lpush(keys[i % 4], f"job{i}")
        time.sleep(0.05)
    deadline = time.time() + 10
    while len(got) < 20 and time.time() < deadline:
        time.sleep(0.1)
    stop.set()
    thread.join(timeout=3)
    assert len(got) == 20, f"only {len(got)} of 20 jobs came out"
    pusher.lpush(keys[0], "late")
    assert pusher.brpop(keys, timeout=2) == (keys[0].encode(), b"late")
    pusher.delete(*keys)


def celery_app(queue: str) -> Any:
    from celery import Celery

    app = Celery("check", broker=f"{URL.rstrip('/')}/1", backend=f"{URL.rstrip('/')}/2")
    app.conf.task_default_queue = queue

    @app.task(name="check.add")
    def add(x: int, y: int) -> int:
        return x + y

    @app.task(name="check.total")
    def total(values: list[int]) -> int:
        return sum(values)

    return app


def celery_round_trip() -> None:
    """A real Celery worker (a child process, solo pool): a task through the broker, its result
    from the result backend, and a chord, which the video pipeline is built on."""
    import subprocess

    from celery import chord

    queue = f"check-{uuid.uuid4().hex[:8]}"
    app = celery_app(queue)
    worker = subprocess.Popen(  # noqa: S603
        [sys.executable, __file__, "--worker", URL, queue],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        add, total = app.tasks["check.add"], app.tasks["check.total"]
        assert add.delay(2, 3).get(timeout=30) == 5
        assert chord([add.s(i, i) for i in range(4)])(total.s()).get(timeout=30) == 12
    finally:
        worker.kill()
        worker.wait()


if sys.argv[1:2] == ["--worker"]:
    celery_app(sys.argv[3]).worker_main(
        [
            "worker",
            "--pool=solo",
            "--without-mingle",
            "--without-gossip",
            "-Q",
            sys.argv[3],
            "--loglevel=WARNING",
        ]
    )
    sys.exit(0)

check("strings, counters, TTL", basics)
check("logical databases (SELECT)", databases)
check("lists, MULTI/EXEC, hashes, RENAME (analytics + usage buffers)", buffers)
check("Lua token bucket (API rate limiter)", lua_bucket)
check("PUBLISH/SUBSCRIBE", pubsub)
check("channels_redis group_send across two layers (Lua, BZPOPMIN)", channels_layer)
check("kombu Redis transport round trip", kombu_broker)
check("BRPOP on several queues under contention (Celery worker)", contended_brpop)
check("Celery task + chord through broker and result backend", celery_round_trip)

if failures:
    print(f"\n{len(failures)} check(s) failed: {', '.join(failures)}")
    sys.exit(1)
print("\nAll checks passed.")
