# Project instructions

- Work only in this Inventory repository unless the user explicitly identifies another repository.
- The owner authorized a central online database on this feature branch: all installations have equal full access, without accounts, profiles or roles. Keep AI/voice local, preserve local verified backups, and never fall back to local inventory writes during disconnection. Archived Google Drive experiments remain excluded.
- Use descriptive `feature/`, `fix/`, `maintenance/`, `release/` or `archive/` branch names. Do not put assistant/tool branding in branch names; this is the owner's explicit preference.
- Preserve previous release tags, installers, business records and recovery backups. Do not rewrite history or delete historical releases as routine cleanup.
- The Windows and Intel Mac builds have native platform packaging, with shared inventory behavior and SQLite format. Use the appropriate release branch and verify relevant changes on each platform.
- Documentation-only maintenance must not trigger unnecessary multi-gigabyte installer rebuilds. Use a skip-CI commit for documentation/branch-organization changes when no runtime code changes.

## Optional AI provider copy
On this separate feature branch the owner authorized optional OpenAI API chat and voice in the full-access Mac edition, while retaining bundled Local AI. Cloud mode must be opt-in with secure customer-owned credentials, app-only scope and the existing validated read-only assistant. Preserve the original full 2.1.0 branch, installers, Limited Access edition and all business data. Never embed or log API keys.

## Full-access donor/test update
On `feature/donor-devices-and-test-stock`, implement the customer's Test/recipient, external old warranty CR and Donor Devices requirements for review. Keep schema v3 and previous clients compatible; typed extension metadata belongs to the existing online/backup ledger. Donor cost recovery is device-level, without invented component costs or historical invoices. Never seed or reset the live shared database for tests. See `docs/DONOR-DEVICES-AND-TESTS.md` for workflow locations and compatibility limits.

The owner also requested and received a matching Windows full-access 2.1.2 installer from this branch. Preserve its separate versions folder and prior installations; see the Windows validation section in the feature notes.

## Serial identity and donor component conditions
The owner clarified that all standard donor parts start checked, unavailable parts are unchecked, extra parts have a separate Add component section, and Device ID comes from the actual serial's last four characters rather than a generated number. Add donor Test and password-authorized future condition edits with full history preservation. Deliver matching Windows/Intel Mac 2.1.3 copies; preserve prior releases and staff behavior. New-format donor records use a versioned extension kind so older clients cannot issue parts whose conditions they do not understand. See `docs/DONOR-DEVICE-CONDITIONS.md` for exact behavior and compatibility.
