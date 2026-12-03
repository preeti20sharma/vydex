"""Brand constants, read from the repository-root ``brand.json``.

Renaming the product means editing ``brand.json`` only: the frontend packages import the same file.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import TypedDict


class Brand(TypedDict):
    name: str
    legalName: str
    tagline: str
    domain: str
    supportEmail: str
    salesEmail: str
    playerGlobal: str


_DEFAULT: Brand = {
    "name": "Vaultstream",
    "legalName": "Vaultstream Inc.",
    "tagline": "Secure video hosting",
    "domain": "vaultstream.dev",
    "supportEmail": "support@vaultstream.dev",
    "salesEmail": "sales@vaultstream.dev",
    "playerGlobal": "Vaultstream",
}

_CANDIDATES = (
    Path(__file__).resolve().parents[2] / "brand.json",  # repo checkout: <repo>/brand.json
    Path(__file__).resolve().parents[1] / "brand.json",  # docker image: /app/brand.json
)


@lru_cache(maxsize=1)
def get_brand() -> Brand:
    for path in _CANDIDATES:
        if path.is_file():
            data = json.loads(path.read_text(encoding="utf-8"))
            return {**_DEFAULT, **data}
    return _DEFAULT


BRAND = get_brand()
BRAND_NAME: str = BRAND["name"]
