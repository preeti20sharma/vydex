---
slug: /authentication
title: Authentication and key levels
sidebar_label: Authentication
---

# Authentication and key levels

Every request to the REST API carries an API key in the `Authorization` header, with the word
`Apisecret` in front of it:

```bash
curl "%API_URL%/v1/videos" -H "Authorization: Apisecret vsk_1a2b3c4d5e6f_..."
```

Call the API from your server only. A key shipped in a web page or a mobile app can be read by
anyone who opens it.

## Creating and storing keys

Keys are made in the dashboard under **Developers**, then **API keys**, by an owner or admin. The
secret looks like `vsk_<prefix>_<secret>` and is shown **once**, when the key is created. Only a
SHA-256 hash of it is stored, so nobody can show it to you again. The dashboard lists each key by
name and prefix, with who created it and when it was last used.

Keep the secret in your server's secret store or environment, never in source control.

## Levels

Each key has one level. A level can do everything the levels above it in this table can:

| Level        | Can                                                                |
| ------------ | ------------------------------------------------------------------ |
| `viewer`     | Read videos, folders, tags, files, params, policies and webhooks   |
| `otpCreator` | Also mint playback OTPs (`POST /videos/{id}/otp`)                  |
| `uploader`   | Also upload and import videos                                      |
| `editor`     | Also edit and delete videos, folders, files, policies and webhooks |

Give each server the lowest level that does its job. A website that only plays videos needs
`otpCreator`; an ingest job needs `uploader`; an admin tool that renames and deletes needs
`editor`. Each operation in the [API reference](/api) names the level it needs.

## Organizations

A key belongs to one organization and only ever sees that organization's data. Another
organization's video, folder, policy or webhook answers `404`, exactly as if it did not exist.
Changes made with a key are written to your organization's audit log with the key's prefix.

## Authentication errors

| Status | `code`                  | Meaning                                                                              |
| ------ | ----------------------- | ------------------------------------------------------------------------------------ |
| 401    | `not_authenticated`     | No `Authorization: Apisecret ...` header                                             |
| 401    | `authentication_failed` | The key is unknown or revoked, or the header is malformed                            |
| 403    | `permission_denied`     | The key's level is too low for this operation; the message says which level it needs |

## Rotating a key

Rotate keys on a schedule, and at once if one may have leaked:

1. Create a new key with the same level.
2. Deploy it to every server that used the old one.
3. Check **Last used** on the old key in the dashboard. Once it stops moving, revoke it.

Revoking takes effect on the next request. Players that are already running keep playing until
their session ends, because sessions don't depend on the key that minted the OTP.
