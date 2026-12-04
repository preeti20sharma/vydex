from django.urls import path

from apps.support import dashboard_views as views

urlpatterns = [
    path("support/", views.SupportInfoView.as_view(), name="support-info"),
    path("support/tickets/", views.TicketsView.as_view(), name="support-tickets"),
    path("support/tickets/<int:pk>/", views.TicketView.as_view(), name="support-ticket"),
    path(
        "support/tickets/<int:pk>/messages/",
        views.TicketReplyView.as_view(),
        name="support-ticket-reply",
    ),
    path(
        "support/tickets/<int:pk>/resolve/",
        views.ResolveTicketView.as_view(),
        name="support-ticket-resolve",
    ),
]
