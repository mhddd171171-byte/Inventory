# Donor device identity, availability and tests — 2.1.3

This update implements the owner's clarification to the full-access Donor Devices workflow. Regular Products, Stock In/Out, existing Stock Out Test tracking, Limited Access, AI providers and all historical installers remain unchanged.

## Device registration and identity

Standard phone/laptop components start checked. Checked means the part is present and usable; uncheck a broken or missing part. The complete catalog stays linked to the source device, including unavailable parts, which cannot be issued. Additional components have their own separated section with Add component, a real part name, availability checkbox and removal of unsaved empty rows. Existing recorded components are retained rather than deleting their history.

The visible Device ID is derived only from the last four characters of the entered serial / IMEI. There is no generated device number. Enter the actual serial, including at least its known last four characters, when creating a device. Previously recorded devices with no serial remain explicitly unidentified until actual information is supplied; none is invented.

Suffixes are not globally unique. A repeated suffix does not merge devices or change their identity: full serials remain visible, the UI warns about shared suffixes, and internal record keys keep the correct parent/part relationships. A duplicate full serial is rejected for a new device. Every component transaction has its own manually entered CR and recipient, independent of Device ID.

## Test and Edit

Each available donor component can be Sold, Used for repair or sent for Test. Test records its real CR, recipient and date, has zero revenue and no selling price, and makes the component unavailable for another issue while held for testing.

Test result offers an explicit choice: Passed — physically returned and Available, or Failed — Damaged / unavailable. A password and note are required. The original test, CR and recipient stay in history. This donor-component return does not add a regular Products stock batch, invent a purchase cost or record a sale.

Edit device / components requires the existing edit password and a reason. Unchecking a component under test records test failure and blocks that part. A genuinely repaired unavailable component can be checked again, leaving the earlier condition/test history intact. Sold/used components and their financial activity cannot be erased, renamed or made available through ordinary Edit; no unrecorded refund or sale reversal is inferred.

The purchase cost, source identity, complete part catalog, each issue's CR and the complete device activity remain visible after sale and archive. Revenue is the sum of actual sold/repair-used amounts, unrecovered cost is max(cost minus revenue, 0), and profit/loss is revenue minus the one purchase cost. Tests and unavailable parts add no sale revenue. Device finances remain separate from ordinary Products/FIFO sales reports.

A device stays active while any usable or under-test part remains. With none remaining, it is archived automatically, even if its final revenue did not recover its cost. Actual future availability changes or added parts can reopen it without deleting old records.

## Compatibility, data protection and validation

SQLite schema remains v3 and the existing nine-table shared connection/backup protocol is preserved. New-format donor records live in the versioned extension ledger. Legacy donor records are read without mutation; an explicit Edit or new-format issue atomically preserves their actual component transactions in the new format and an upgrade audit. No migration runs against customer data during development.

Use **2.1.3 on every full-access installation** to view/manage the new-format donor records. Older full-access versions ignore this new ledger format rather than exposing unavailable parts as saleable. Existing Limited Access and regular product balances are unaffected. Backups and online dump/import preserve the complete new history.

Backend checks cover serial-derived identity, duplicate full serials and shared suffixes, device/component ownership, unavailable/under-test issue rejection, zero-price test holds, password checks, single-use test resolution, Edit-based test failure and repair, protected sales, legacy history preservation, automatic archive, unchanged schema, backup/online restore and concurrent double-issue rejection. Browser workflows exercise the actual React forms with isolated IPC fixtures; native tests use isolated SQLite stores. Production business records are never seeded, reset or used for destructive test fixtures.

Local AI/OpenAI behavior is inherited. Physical customer hardware, live funded OpenAI/audio quality and live Turso on the customer Mac remain separate acceptance checks.

## 2.1.3 release verification

Both installers use source 5075284551049d58cdf528a10caa44c6c4cb5fa3. Frontend validation passed 36 unit tests and 35 browser workflows.

- Windows x64 SHA-256 d38d8a7a165cb1aa62742460d1efa4f63a0c148918001094ee9df1b6962ff717. Verified the staged release binaries, 38 AI files and 16 voice files. Backend tests passed 95 with two skipped. An isolated debug build read the shared snapshot, exercised the new form without saving, and closed normally. The installer was not run over the existing installation.
- [Intel Mac build](https://github.com/mhddd171171-byte/Inventory/actions/runs/50652893640) SHA-256 0048ba53e3a799118cc518f65a620fa673a766e853d54b96a03c9b4c9d05d9aa. Backend tests passed 95 with five skipped in the main run. Two Keychain tests passed separately. The installed app preserved the test database, initialized local AI in 20.44 seconds, and closed its helpers. All three distribution parts and the reconstructed DMG matched their checksums.
