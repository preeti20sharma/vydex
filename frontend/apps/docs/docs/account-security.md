---
slug: /account-security
title: Account security settings
sidebar_label: Account security
---

# Account security settings

The **Security** page in the dashboard holds rules that apply to every video in your account, on
top of the rules each OTP or [policy](/otp-and-policies) carries. Changing them needs the
**Manage security** permission (owners and admins have it). Every change is recorded in the audit
log, and new sessions see it within a minute.

## Domain whitelist

List the websites that may embed your videos: `example.com` matches that domain and its `www.`
form, and `*.example.com` matches its subdomains only.

| Override video and API whitelists | Which whitelist a page must pass                                         |
| --------------------------------- | ------------------------------------------------------------------------ |
| Off (default)                     | The OTP's own `whitelisthref` (or its policy's) **and** the account list |
| On                                | Only the account list; the OTP's whitelist is ignored                    |

An empty account list adds no rule. The override needs at least one domain: turning it on with an
empty list is refused with `domains_required`.

When any domain rule applies and the player can't tell which page it is on, the session is
refused (`domain_unknown`), so the rule fails closed. A page that isn't allowed is refused with
`domain_not_allowed` and recorded as a `bad_origin` finding in the
[piracy tracker](/piracy-protection).

## Countries and IP addresses

Each list has a mode:

| Mode       | Countries                         | IP addresses                        |
| ---------- | --------------------------------- | ----------------------------------- |
| Off        | No country rule                   | No IP rule                          |
| Block      | Refuse viewers in these countries | Refuse viewers from these addresses |
| Allow only | Play only in these countries      | Play only from these addresses      |

Countries are two-letter ISO 3166 codes, such as `IN` or `FR`. IP entries can be single addresses
(`203.0.113.7`) or CIDR ranges (`10.0.0.0/8`), IPv4 or IPv6. A value that isn't one is refused
with `invalid_rules`.

Country rules **fail closed**: when the viewer's country can't be determined, a session under a
country rule is refused (`country_unknown`). A viewer outside the allowed countries sees "This
video isn't available in your country" (`country_not_allowed`).

These lists apply on top of each OTP's `ipGeo` rules; a viewer must pass both.

## iOS and Safari playback (FairPlay)

Without DRM, Safari on iPhone, iPad and Mac plays %BRAND% videos as HLS encrypted with AES-128.
Apple's FairPlay DRM adds hardware-backed protection; it needs a multi-DRM license provider
configured for your deployment (see [DRM](/drm)). The **iOS/Safari playback** tab shows the
provider, its DRM systems and the FairPlay status:

| Status               | Meaning                                                                    |
| -------------------- | -------------------------------------------------------------------------- |
| Provider required    | No provider with FairPlay is configured; FairPlay is not used for playback |
| Not in your plan     | Your plan doesn't include FairPlay (the trial doesn't)                     |
| Certificate required | A provider is ready; upload your certificate to turn FairPlay on           |
| Available            | Safari and iOS viewers of DRM-packaged videos get FairPlay licenses        |

The player fetches the certificate from the license service
(`GET /v1/fairplay/certificate`), so you only upload it here. To upload your Apple FairPlay
certificate:

1. In the [Apple Developer portal](https://developer.apple.com/account/resources/certificates/list),
   request a **FairPlay Streaming** certificate. Apple asks for a certificate signing request and
   gives you a `.cer` file.
2. Open **Security**, then **iOS/Safari playback**, and upload the `.cer` file (DER or PEM, up to
   64 KB).
3. Check the details shown: subject, serial number, SHA-256 fingerprint and expiry date. Upload a
   new certificate before it expires.

The certificate is validated and stored encrypted. A file that isn't an X.509 certificate is
refused with `invalid_certificate`, and an expired one with `certificate_expired`. Deleting the
certificate asks for confirmation first.

## Original-file download

Under **Advanced** you can let your team download the original uploaded files. Because those files
are unprotected, the switch is temporary:

- Turning it on emails every owner and admin of the account and is recorded in the audit log.
- It switches itself off after **24 hours**. The dashboard shows how long is left.
- You can turn it off sooner at any time.

## Related

- [OTP options and policies](/otp-and-policies): per-video whitelists, country and IP rules, and
  watermarks.
- [Piracy protection](/piracy-protection): finding and blocking viewers who share or rip videos.
- [Errors](/errors): every refusal code.
