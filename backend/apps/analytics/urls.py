"""Analytics, piracy and security routes: dashboard (mounted under /api/app/) and public
(``public_urlpatterns``, under /v1/)."""

from django.urls import path

from . import public_views, views

urlpatterns = [
    path("analytics/overview/", views.OverviewView.as_view(), name="analytics-overview"),
    path("analytics/bandwidth/", views.BandwidthView.as_view(), name="analytics-bandwidth"),
    path("analytics/videos/", views.VideoUsageView.as_view(), name="analytics-videos"),
    path(
        "analytics/videos/<str:video_id>/",
        views.VideoAnalyticsView.as_view(),
        name="analytics-video",
    ),
    path("analytics/views/", views.ViewsView.as_view(), name="analytics-views"),
    path("analytics/watch-time/", views.WatchTimeView.as_view(), name="analytics-watch-time"),
    path("analytics/devices/", views.DevicesView.as_view(), name="analytics-devices"),
    path("analytics/blocked/", views.BlockedView.as_view(), name="analytics-blocked"),
    path("piracy/summary/", views.PiracySummaryView.as_view(), name="piracy-summary"),
    path("piracy/viewers/", views.PiracyViewersView.as_view(), name="piracy-viewers"),
    path("piracy/timeline/", views.PiracyTimelineView.as_view(), name="piracy-timeline"),
    path("piracy/export/", views.PiracyExportView.as_view(), name="piracy-export"),
    path("piracy/blocks/", views.BlocksView.as_view(), name="piracy-blocks"),
    path("piracy/blocks/<int:pk>/", views.BlockView.as_view(), name="piracy-block"),
    path("piracy/warn/", views.WarnView.as_view(), name="piracy-warn"),
    path("piracy/settings/", views.PiracySettingsView.as_view(), name="piracy-settings"),
    path("piracy/watch-rules/", views.WatchRulesView.as_view(), name="piracy-watch-rules"),
    path("piracy/watch-rules/<int:pk>/", views.WatchRuleView.as_view(), name="piracy-watch-rule"),
    path("security/settings/", views.SecuritySettingsView.as_view(), name="security-settings"),
    path(
        "security/original-download/",
        views.OriginalDownloadView.as_view(),
        name="security-original-download",
    ),
    path("security/fairplay/", views.FairPlayView.as_view(), name="security-fairplay"),
]

# Public routes, included by config/urls_public_v1.py. The heartbeat is player-facing and stays
# out of the public API document (it lives under /v1/playback/).
public_urlpatterns = [
    path("playback/heartbeat", views.HeartbeatView.as_view(), name="playback-heartbeat"),
    path("playback/integrity", views.IntegrityView.as_view(), name="playback-integrity"),
    path(
        "analytics/videos/<str:video_id>",
        public_views.VideoAnalyticsView.as_view(),
        name="analytics-video",
    ),
    path(
        "analytics/users/<path:user_id>",
        public_views.UserAnalyticsView.as_view(),
        name="analytics-user",
    ),
]
