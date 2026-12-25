# Guided setup preview

This branch starts from Terra Desk v0.2.1. It is a development preview for v0.3.0 and has not been published as a release.

Open **Settings → Guided setup** on the dashboard, or use **Start guided setup** in a new trial. The wizard can also be opened at `/#setup`. The trial keeps live connections and delivery disabled.

1. Choose the active business. In a live installation, add a business through the existing owner controls. Optionally add a logo, contact phone and email for the handover card. The card is kept in the current browser tab and cleared on sign-out. It does not set the outgoing identity or change a signature.
2. Review the active channel count. On a live installation use the existing account verification form. Verification can start collection.
3. Open the receiver screen for a live business with an active mailbox. Import project JSON there. Enter keys only in the form installer.
4. Open Sales to edit pipeline options, then return to the guide and confirm your check.
5. Use the HTTPS owner recovery dialog and follow the Linux operator instructions for backups. The browser cannot schedule root services or inspect private backup material.
6. Test the API and database via the read-only health check. Confirm actual test delivery separately. No sample messages or automatic replies are sent by the wizard.

The guide stores step progress and manual confirmations for each business in the current tab. It does not turn a trial into a live system, change static production policies or configure external providers on your behalf. Fully automated server provisioning and persistent shared branding remain future work.
