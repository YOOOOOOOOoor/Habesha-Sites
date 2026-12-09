-- The expiry reminder ledger is append-only and must be usable by the API role.
GRANT SELECT, INSERT ON public.customer_subscription_expiry_reminders TO habesha_sites_app;
