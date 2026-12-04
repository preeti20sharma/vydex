"""Live routes: the dashboard API (``urlpatterns``, under /api/app/live/) and the public API
(``public_urlpatterns``, under /v1/)."""

from django.urls import path

from . import public_views, views

S = "streams/<str:stream_id>/"

urlpatterns = [
    path("access/", views.AccessView.as_view(), name="live-access"),
    path("streams/", views.StreamsView.as_view(), name="live-streams"),
    path(S, views.StreamView.as_view(), name="live-stream"),
    path(f"{S}rotate-key/", views.RotateKeyView.as_view(), name="live-rotate-key"),
    path(f"{S}start/", views.StartView.as_view(), name="live-start"),
    path(f"{S}stop/", views.StopView.as_view(), name="live-stop"),
    path(f"{S}preview-otp/", views.PreviewView.as_view(), name="live-preview-otp"),
    path(f"{S}health/", views.HealthView.as_view(), name="live-health"),
    path(f"{S}sessions/", views.SessionsView.as_view(), name="live-sessions"),
    path(f"{S}chat/", views.ChatView.as_view(), name="live-chat"),
    path(f"{S}chat/clear/", views.ClearChatView.as_view(), name="live-chat-clear"),
    path(f"{S}chat/<int:message_id>/", views.ChatMessageView.as_view(), name="live-chat-message"),
    path(f"{S}slow-mode/", views.SlowModeView.as_view(), name="live-slow-mode"),
    path(f"{S}mutes/", views.MutesView.as_view(), name="live-mutes"),
    path(f"{S}mutes/<str:author_id>/", views.MuteView.as_view(), name="live-mute"),
    path(f"{S}polls/", views.PollsView.as_view(), name="live-polls"),
    path(f"{S}polls/<int:poll_id>/", views.PollView.as_view(), name="live-poll"),
    path(f"{S}polls/<int:poll_id>/open/", views.PollOpenView.as_view(), name="live-poll-open"),
    path(f"{S}polls/<int:poll_id>/close/", views.PollCloseView.as_view(), name="live-poll-close"),
    path(
        f"{S}polls/<int:poll_id>/reveal/", views.PollRevealView.as_view(), name="live-poll-reveal"
    ),
]

public_urlpatterns = [
    path("live", public_views.ApiLiveStreamsView.as_view(), name="live-streams"),
    path("live/<str:stream_id>", public_views.ApiLiveStreamView.as_view(), name="live-stream"),
    path("live/<str:stream_id>/start", public_views.ApiStartLiveView.as_view(), name="live-start"),
    path("live/<str:stream_id>/stop", public_views.ApiStopLiveView.as_view(), name="live-stop"),
    path("live/<str:stream_id>/otp", public_views.ApiLiveOtpView.as_view(), name="live-otp"),
]
