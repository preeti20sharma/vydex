---
slug: /lms
title: Moodle and other LMSs
sidebar_label: Moodle and LMS
description: Set up protected videos in Moodle and other learning management systems without plugin code.
---

# Moodle and other LMSs

An OTP plays once, for one viewer, for a few minutes, so it has to be minted by a server when the
learner opens the lesson. How you do that depends on the LMS.

| LMS                                                     | Setup                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------- |
| WordPress LMS plugins (LearnDash, LifterLMS, Tutor LMS) | The [WordPress plugin](/wordpress): shortcode or block        |
| Moodle                                                  | A URL resource that opens a watch page on your server (below) |
| Canvas, Blackboard, D2L                                 | A watch page on your server behind your single sign-on        |
| Platforms that only accept a static embed code          | Link to a watch page on your own site                         |

Never paste a rendered OTP iframe into a course page: it expires and binds to the first viewer
who plays it. LTI 1.3 support is planned.

## Moodle

No Moodle plugin is needed. Moodle's **URL** resource can open a page on your server and pass the
learner's details as URL parameters, signed with a secret phrase.

### 1. Host a watch page

On a server you control, host a page that checks Moodle's code, mints an OTP with the learner's
details as the watermark, and shows the player. Keep `API_SECRET` and the secret phrase in the
server's environment.

```php
<?php
// watch.php, opened by a Moodle URL resource with these URL variables:
//   uid = "User id", name = "User full name", email = "User email", code = "Encrypted code"
// The encrypted code is md5(viewer IP + the URL module's secret phrase).
$phrase = getenv('MOODLE_URL_SECRET_PHRASE');
if (!$phrase || !hash_equals(md5($_SERVER['REMOTE_ADDR'] . $phrase), $_GET['code'] ?? '')) {
    http_response_code(403);
    exit('Open this video from your course.');
}
$videoId = preg_replace('/[^A-Za-z0-9_-]/', '', $_GET['video'] ?? '');
$ch = curl_init('%API_URL%/v1/videos/' . $videoId . '/otp');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Apisecret ' . getenv('API_SECRET'),
        'Content-Type: application/json',
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'ttl' => 300,
        'userId' => substr($_GET['uid'] ?? '', 0, 128),
        'name' => substr($_GET['name'] ?? '', 0, 100),
        'email' => substr($_GET['email'] ?? '', 0, 254),
        'annotate' => [['type' => 'rtext', 'text' => '{name} {email}', 'alpha' => '0.6']],
    ]),
]);
$data = json_decode(curl_exec($ch), true);
if (empty($data['otp'])) {
    exit("This video can't be played right now.");
}
$src = '%PLAYER_URL%/v1/?otp=' . rawurlencode($data['otp'])
    . '&playbackInfo=' . rawurlencode($data['playbackInfo']);
header('Cache-Control: no-store');
?>
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<iframe src="<?= htmlspecialchars($src) ?>" style="width:100%;aspect-ratio:16/9;border:0"
  allow="encrypted-media; autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>
```

If your account uses a domain whitelist, add the watch page's domain to it.

### 2. Set the secret phrase in Moodle

As a Moodle administrator, open **Site administration › Plugins › Activity modules › URL**. Set
**Secret phrase** to the same value as `MOODLE_URL_SECRET_PHRASE`, and make sure URL variables are
allowed.

### 3. Add the video to a course

1. In the course, turn editing on and add an activity or resource: **URL**.
2. External URL: `https://your-server.example/watch.php?video=VIDEO_ID`.
3. Under **Appearance**, choose **Embed** or **In pop-up**.
4. Under **URL variables**, add four parameters: `uid` = **User id**, `name` = **User full name**,
   `email` = **User email**, `code` = **Encrypted code**.
5. Save. Each time a learner opens the resource, the watch page mints a new OTP for them.

The encrypted code shows the link came from your Moodle for this viewer's IP address. It is not
time-limited, so the OTP's short lifetime and first-viewer binding, the watermark, and the
[piracy tracker](/piracy-protection) do the rest. Learners whose IP address changes between Moodle
and the watch page (some proxies do this) need to reopen the resource.

## Canvas, Blackboard and D2L

Until LTI support arrives, build a watch page like the Moodle one, but protect it with your own
sign-in (for example your single sign-on) instead of the Moodle code, and fill the watermark from
the signed-in user. Link to it from the course as an external URL or page.

## Platforms with static embeds only

Some hosted course platforms only accept a fixed embed code. An OTP can't be fixed in a page, so
link from the lesson to a watch page on your own site behind your own sign-in.
