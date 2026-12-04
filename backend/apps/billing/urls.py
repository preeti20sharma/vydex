from django.urls import path

from apps.billing import views

urlpatterns = [
    path("billing/catalog/", views.CatalogView.as_view(), name="billing-catalog"),
    path("billing/summary/", views.SummaryView.as_view(), name="billing-summary"),
    path("billing/usage/", views.UsageHistoryView.as_view(), name="billing-usage"),
    path("billing/quote/", views.QuoteView.as_view(), name="billing-quote"),
    path("billing/orders/", views.OrdersView.as_view(), name="billing-orders"),
    path("billing/invoices/", views.InvoicesView.as_view(), name="billing-invoices"),
    path("billing/invoices/<int:pk>/", views.InvoiceView.as_view(), name="billing-invoice"),
    path(
        "billing/invoices/<int:pk>/cancel/",
        views.CancelInvoiceView.as_view(),
        name="billing-invoice-cancel",
    ),
    path(
        "billing/invoices/<int:pk>/confirm/",
        views.ConfirmInvoiceView.as_view(),
        name="billing-invoice-confirm",
    ),
    path(
        "billing/invoices/<int:pk>/print/",
        views.InvoicePrintView.as_view(),
        name="billing-invoice-print",
    ),
    path("billing/transactions/", views.TransactionsView.as_view(), name="billing-transactions"),
    path(
        "billing/payment-methods/",
        views.PaymentMethodsView.as_view(),
        name="billing-payment-methods",
    ),
    path(
        "billing/staff/invoices/<int:pk>/mark-paid/",
        views.StaffMarkPaidView.as_view(),
        name="billing-staff-mark-paid",
    ),
]
