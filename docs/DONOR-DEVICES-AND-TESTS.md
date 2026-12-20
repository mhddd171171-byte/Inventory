# Full-access 2.1.2 — review candidate

This separate feature branch extends the full-access optional-AI 2.1.1 edition. Previous full-access and Limited Access source branches, installers and installed applications are preserved. No customer database was changed while developing or testing this update.

## Locations and behavior

- **Stock Out → each product line → below Quantity:** Test joins Personal Use and Damage; Warranty stays in that same box. Test requires a manually typed CR and recipient/technician. Personal Use requires the recipient name. Neither is a sale; selling price is disabled and zero, and actual FIFO stock is deducted once. A mixed transaction keeps the customer sales CR separate from each Test CR.
- **Search → Movement type:** Under test shows still-open tests; All test history retains finished tests. Typing Test, under test, تيست, تحت الاختبار or قيد الاختبار also finds open tests. Code, product, recipient, CR and dates combine. Search PDF/Excel includes the matching issued parts and holders. Monthly reports keep Test cost separate from sales revenue and units sold.
- **Finish test:** password and outcome note close tracking status only. The part stays issued. This is explicitly not a stock return, sale, refund or conversion. The customer did not specify a test-return/resale workflow; review that separately before adding inventory movements.
- **Stock Out → product-line Warranty:** enter the original CR manually and select “Old CR predates this system” when its sale is not registered. Enter the new warranty CR, replacement part, quantity and reason. Existing CRs must use their eligible recorded sale to preserve return limits. An external CR is a reference, never a fabricated historical invoice. The replacement deducts FIFO stock at zero revenue, recognizing its cost once on the current replacement date.
- **Workspace → Donor Devices:** separate Active and Archive lists, search by brand/model/serial, and a dedicated page per device. Register phone/laptop, brand/model, whole purchase cost/date, optional serial/IMEI and physically usable components. Type-specific checkboxes include named Other Components for extra parts.
- **Device → Sell / use:** record Sold or Used for repair, manual CR, actual amount collected (zero when no payment), technician/recipient and date. The backend verifies device/component ownership and prevents reusing an issued component, including concurrent requests.
- **Device financial summary:** recovered revenue is the sum of actual component receipts; unrecovered cost is max(purchase cost minus revenue, 0); profit/loss to date is revenue minus the one original purchase cost. Counts distinguish sold, used and remaining components. No cost or resale value is guessed for individual components. These donor records are separate from regular Products/FIFO stock and ordinary monthly sales reports to avoid double counting.
- When no component remains, the device automatically becomes Completed and appears in Archive. Purchase details, all component transactions, CRs and final financials remain available.

## Shared database, backups and compatibility

The SQLite schema remains version 3. Typed, versioned extension records use the existing `legacy_archive` ledger, which already participates in online changed-row transactions, revision/epoch conflict checks, idempotency receipts and verified local `.db` backups. Parameters remain validated and bound. No disconnected local-write fallback is added.

Older clients preserve the extension records and calculate the same physical regular-product balances, but do not display the new Test/donor/external-warranty metadata. Their compatible base projection shows Test as non-sale Personal Use and external warranty as a non-sale zero-price Damage issue. Use the updated full-access version to manage and interpret these new workflows. Existing Limited Access is not rebuilt or expanded.

## Validation and limits

Windows native backend: 89 passed, 2 opt-in model/speaker tests skipped. Coverage includes atomic mixed sale/Test rollback, required recipients/CR, accurate Test and sale totals, external warranty without creating an old invoice, donor cost recovery/archive, invalid component/date rejection, concurrent double-issue rejection, unchanged schema, online dump/import and `.db` backup restore.

Frontend logic: 36 passed, including English/Arabic Test aliases, recipient/CR filters, finished history, financial exclusions and actual PDF/Excel report generation. Browser regression: 34 passed with Mac controls enabled. It uses actual React with test-only IPC, not customer data; it covers the new forms, 100 → 90 → 120 OMR device recovery, archiving, component type lists, dark surfaces and existing workflows. Browser fixtures do not replace native database or installed-Mac testing.

Physical customer hardware and live paid OpenAI chat/voice remain untested. Local AI and optional OpenAI provider behavior are inherited from 2.1.1; no API credential is packaged. The installer remains ad-hoc signed, not Apple-notarized.


## Intel Mac installer result

Runtime source commit: `96feb6c047baea37e3dc4f2ecea92ae68a773fd5`. [Native build and verification](https://github.com/mhddd171171-byte/Inventory/actions/runs/50559723907) completed successfully. Intel Mac backend: 89 passed, 5 platform/opt-in tests ignored; the two isolated Keychain round-trip tests also passed when explicitly selected. The mounted/installed app launched, retained its old fixture database, loaded Local AI in 13.23 seconds, initialized its voice worker, and exited with its owned helpers. All 17 bundled model hashes matched. Saved API-provider startup preserved the database and did not launch local models.

The single assembled `Inventory Manager_2.1.2_x64.dmg` is 3,561,573,906 bytes; SHA256 `b8c592d3a55f764083f941280eb2ed3e007d106cb2a4bde8d6bd01c5d2c6da63`. Each distribution part and the assembled file were verified. [Release and distribution parts](https://github.com/mhddd171171-byte/Inventory/releases/tag/macos-v2.1.2-build50559723907-1). The distributor has a single ready-to-copy DMG under the project's versions folder; the customer does not need to assemble parts.

Live Turso connectivity on Mac, the physical customer Mac, customer microphone/speakers and funded OpenAI conversation/voice were not exercised. New business rules were tested with isolated native SQLite stores and online dump/import fixtures; production cloud data was not used as a destructive test fixture.


## Matching Windows 2.1.2 installer

The owner subsequently requested the matching Windows full-access installer. It was built from the same runtime source commit `96feb6c047baea37e3dc4f2ecea92ae68a773fd5`, with the same Test, recipient, external warranty, donor devices and Local/OpenAI provider features. No business code changes or Mac rebuild were needed.

Windows packaging includes the native x64 app, Windows llama.cpp/voice executables, all 17 AI/voice model files and the offline WebView2 installer. All 38 AI manifest entries and 16 voice model entries were verified. The Windows resource checksum document was refreshed for the exact packaged documentation bytes; model and runtime executable pins remained unchanged.

The actual release executable was launched from a separate staged package tree. Read-only live database loading, the Test/recipient controls, external warranty control, Under Test search, mobile/laptop component lists and Local/OpenAI settings options passed, with no business-write calls or frontend exceptions. The user's saved AI-off state was respected. The app closed normally; the existing installed executable, legacy local database file and connection configuration retained their original hashes. The setup EXE was not executed to replace the user's current installation during this check. Funded OpenAI/audio quality and a clean-machine installation walkthrough remain untested.

Installer: `Inventory Manager_2.1.2_x64-setup.exe`; 3,694,351,231 bytes. SHA256 `30c0fbeb1b26e35bcc762ade7c3119823e818c9b3b4e2f16d55843d74bc9cc06`. A verified single EXE is in the project's `versions/Inventory Manager 2.1.2 - Windows - Full Access/` folder, with Windows validation and update instructions. Close Inventory Manager and run the setup into the existing full-access installation; do not uninstall first.
