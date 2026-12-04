---
slug: /piracy-protection
title: Piracy protection
sidebar_label: Piracy protection
---

# Piracy protection

Encryption and watermarks make a copied video hard to use. The piracy tracker looks for the
people trying anyway: shared logins, automated browsers, embeds on sites you didn't allow, and
viewers who watch far more than a course needs. It scores each viewer, ranks them by priority,
and lets you block them, by hand or automatically.

The tracker is on the Growth plan and above. Watch-time rules need Scale or above. Reading the
tracker needs the **View analytics** permission; blocking, warning and changing the rules need
**Manage security**.

:::tip

Pass a `userId` when you [mint OTPs](/otp-and-policies). Without one, viewers can only be told
apart by IP address, and the credential-sharing rules can't fire.

:::

## What the player reports

While a video plays, the player sends a heartbeat every 10 seconds and on start, pause, seek, end
and error. Besides the position and watch time, each heartbeat carries a few signals the browser
exposes cheaply:

| Signal           | Meaning                                                               |
| ---------------- | --------------------------------------------------------------------- |
| `webdriver`      | The browser says it is driven by automation (`navigator.webdriver`)   |
| `headless`       | The user agent is a headless browser                                  |
| `devtools`       | Developer tools look open (only checked when the player isn't framed) |
| `encryptedMedia` | The browser offers encrypted media (EME); `false` when it is missing  |
| `visibility`     | Whether the page is `visible` or `hidden`                             |

The server decides which organization, video and viewer a heartbeat belongs to from the session
token alone, so a viewer can't report for someone else.

## Rules

Each rule that fires is stored as a **finding** with its evidence, at most once per session, hour
or day depending on the rule.

| Rule                                          | Checked       | Fires when                                                                                         | Weight         |
| --------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------- | -------------- |
| `concurrent_sessions`                         | Heartbeat     | One `userId` plays on more devices at once than the sharing limit (3)                              | 30             |
| `many_ips`, `many_countries`                  | Every 5 min   | One `userId` starts sessions from more than 5 IP addresses, or more than 2 countries, in 24 hours  | 25, 30         |
| `bad_origin`                                  | Session start | The embedding page is not on the OTP's or the account's whitelist                                  | 20             |
| `otp_reuse`                                   | Session start | A second browser or network opens an OTP already bound to a viewer                                 | 25             |
| `devtools`, `webdriver`, `headless`, `no_eme` | Heartbeat     | The player reports developer tools, automation, a headless browser or no encrypted-media support   | 10, 35, 35, 10 |
| `license_failures`                            | Every 5 min   | A session has 5 refused key requests within 30 minutes                                             | 20             |
| `manifest_without_license`                    | Every 5 min   | A session fetched a manifest but asked for no key within 5 minutes                                 | 20             |
| `watch_time`                                  | Every 5 min   | A `userId` watched a folder's videos for longer than a [watch-time rule](#watch-time-rules) allows | 40             |
| `concurrent_limit`                            | Session start | The [concurrent-session limit](#concurrent-session-limit) refused a session                        | 15             |
| `blocked_entity`                              | Session start | A blocked `userId` or IP tried to play                                                             | 5              |

The sharing limits (3 sessions, 5 IPs, 2 countries) and the license-failure count are settings
you can change.

## Scoring and priority

A viewer's **severity score** is the sum of their findings' weights over the last 30 days, with
each rule counted at most three times, so one noisy rule can't dominate. The thresholds turn the
score into a priority:

| Priority | Score (default) |
| -------- | --------------- |
| None     | Under 10        |
| Low      | 10 to 39        |
| Medium   | 40 to 79        |
| High     | 80 and above    |

Open **Piracy tracker**, then **Rules**, to change every rule's weight (at 0 a rule still records findings but adds nothing to the score), the
three thresholds (they must be above zero and in order: low, medium, high), the sharing limits and
the license-failure count.

## The tracker

**Piracy tracker** in the dashboard shows:

- **KPI tiles:** total attempts (findings in the period), blocked sessions, confirmed piracy
  (viewers at high priority or blocked), flagged viewers and active blocks.
- **Viewers**, highest score first: blocked sessions, top reason, severity score and a Low,
  Medium or High badge. Filter by priority, search by `userId` or IP address, and page through
  the results. **Export CSV** downloads the same table with the same filters.
- **A timeline** for each viewer: their sessions, findings and your team's actions, newest first,
  with the IP address, device fingerprint, user agent, country and reason of each.
- **Blocks:** every block, active or ended, with who made it and when it ends.
- **Rules** and **Watch-time rules:** the settings on this page.

## Blocking viewers

From a viewer's timeline you can:

| Action        | Effect                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------- |
| Block user ID | Refuse every new session for that `userId`, for a number of hours or until you unblock it |
| Block IP      | The same for an IP address                                                                |
| Warn          | Record a warning on the viewer's timeline (no effect on playback)                         |
| Unblock       | End a block at once                                                                       |

A blocked viewer is refused at session start with the code `blocked`. A session that is already
playing stops at its next heartbeat: the server answers `stop: {"code": "blocked"}`, revokes the
session so manifests and keys stop working too, and the player shows the message. Every block is
recorded in the audit log and sends the `security:blocked` [webhook](/webhooks).

### Auto-block

Auto-block is off by default. When you turn it on (under **Rules**):

| Setting           | Meaning                                                           |
| ----------------- | ----------------------------------------------------------------- |
| Block at          | The priority that triggers a block: Medium or High (default High) |
| Also block the IP | Block the viewer's latest IP address as well                      |
| Block for         | Hours the block lasts (default 24); 0 keeps it until you unblock  |

## Concurrent-session limit

Set the concurrent-session limit under **Rules** to refuse a new device while the same
`userId` is already playing on that many others. The refusal code is `concurrent_limit`. A device
counts as playing for 35 seconds after its last heartbeat, so closing a tab frees its place
quickly. Leave it empty to allow any number; the `concurrent_sessions` rule still flags heavy
sharing either way.

## Watch-time rules

A watch-time rule sets how much a viewer may watch of one folder (a course, say) within a window:

| Field        | Meaning                                                               |
| ------------ | --------------------------------------------------------------------- |
| Folder       | The folder the rule covers, subfolders included                       |
| Time allowed | Total watch time allowed per `userId`, at least one minute            |
| Window       | Days counted back from today (default 180)                            |
| Auto-block   | Block a viewer as soon as they go over, instead of only flagging them |

Viewers who go over get a `watch_time` finding and appear in the tracker. Watch-time rules are on
the Scale plan and above; an account can have up to 100.
