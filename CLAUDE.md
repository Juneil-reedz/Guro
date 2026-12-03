# Notes for AI coding assistants

## Commits and pull requests

- Never add `Co-Authored-By: Claude ...`, `Claude-Session: ...` or any other line that credits Claude or Anthropic to a commit message. The owner does not want Claude listed as a contributor to this repository.
- Commit as the repository owner (`Juneil-reedz <Juneil-reedz@users.noreply.github.com>`), never as Claude.

## App

- The developer shown in the app and installer is Fatima Reedzqha Asaad. Don't mention GitHub or other projects on screen.
- Pricing: 30-day free trial, then ₱299/month (`src/shared/config.js`). The administrator email is areedzgonzales@gmail.com (`supabase/schema.sql`, table `admins`).
- Any change to `supabase/schema.sql` must keep `supabase/test/policies.sql` passing, and the owner must re-run the schema in the Supabase SQL Editor.
