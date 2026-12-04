from django.urls import path

from apps.accounts import views

urlpatterns = [
    path("csrf/", views.CsrfView.as_view(), name="csrf"),
    path("me/", views.MeView.as_view(), name="me"),
    path(
        "me/active-organization/",
        views.ActiveOrganizationView.as_view(),
        name="active-organization",
    ),
    path("organizations/", views.OrganizationsView.as_view(), name="organizations"),
    path("organization/", views.OrganizationView.as_view(), name="organization"),
    path(
        "organization/delete/",
        views.DeleteOrganizationView.as_view(),
        name="organization-delete",
    ),
    path("organization/exports/", views.DataExportsView.as_view(), name="organization-exports"),
    path(
        "organization/exports/<int:pk>/download/",
        views.DataExportDownloadView.as_view(),
        name="organization-export-download",
    ),
    path("team/", views.TeamView.as_view(), name="team"),
    path("team/members/<int:pk>/", views.MemberView.as_view(), name="team-member"),
    path("team/invitations/", views.InvitationsView.as_view(), name="team-invitations"),
    path("team/invitations/<int:pk>/", views.InvitationView.as_view(), name="team-invitation"),
    path(
        "team/invitations/<int:pk>/resend/",
        views.ResendInvitationView.as_view(),
        name="team-invitation-resend",
    ),
    path("invitations/<str:token>/", views.InvitationPreviewView.as_view(), name="invitation"),
    path(
        "invitations/<str:token>/accept/",
        views.AcceptInvitationView.as_view(),
        name="invitation-accept",
    ),
]
