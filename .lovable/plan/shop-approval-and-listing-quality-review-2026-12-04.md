# Shop Approval and Listing Quality Review

## User-facing changes
- New merchant shops enter Pending automatically; existing shops move to Pending for fresh review, and admins approve them from the existing Shop Reviews area.
- Repair Fashion search so legacy category labels still match, while keeping only approved, unexpired listings public.
- Score each new listing for completeness through AI Gateway. Show the score and any suspicious or unclear details to sellers and admins; all listings remain pending until an admin decides.
- Add an idempotent SQL migration for the shop-status, category-search, review metadata, and security changes. Do not apply it to the external production database.

## Technical details
- Use an authenticated TanStack server function to read the caller-owned listing, stream a schema-constrained GPT-6 Astra Responses result, and persist the result only after ownership verification.
- Protect AI-produced fields against direct client edits; retain existing listing moderation and shop review guardrails.
- Extend the existing admin moderation and seller dashboard views rather than adding duplicate review workflows.
- Validate the migration against the checked-in schema, run focused checks and preview verification, and provide a standalone SQL copy.
