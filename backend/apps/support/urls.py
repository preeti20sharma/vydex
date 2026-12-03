from django.urls import path

from .views import AffiliateApplicationView, ContactRequestView

app_name = "site"

urlpatterns = [
    path("contact/", ContactRequestView.as_view(), name="contact"),
    path("affiliate/", AffiliateApplicationView.as_view(), name="affiliate"),
]
