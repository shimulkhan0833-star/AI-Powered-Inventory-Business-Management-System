# Decision log and AI usage log

These are working drafts reconstructed from the project and conversation. Confirm dates, evidence and personal decisions yourself. Do not submit placeholders as completed history. The assignment asks for a Day 3 update and at least two AI mistakes you personally caught; these must be recorded from actual events.

## Decision log

Date for each entry: **to verify**. Alternatives and reasons below are documented design rationales, not proof that every option was formally evaluated at the time.

| Decision | Options considered | Evidence and reason | What would change the decision |
|---|---|---|---|
| Shared database with `business_id` | Shared tables or separate database per business | Simpler MVP operations and per-business scoping; project conversation and models. | Isolation, compliance or scale requirements justify dedicated databases. |
| Owner and salesperson roles | One shared role or separate roles | Assignment requires both; server tests confirm restrictions on purchase cost. | Validated need for additional roles and a permission model. |
| Owner creates salesperson credentials | Invitation or owner-created password | Explicit project preference and existing employee flow; account recovery is a limitation. | User testing or security requirements support invitations and self-service recovery. |
| Record stock balance and movements | Balance only, movements only, or both | Fast balance reads plus traceability; requires atomic updates. | Reconciliation problems or throughput demand a different ledger design. |
| Reject sales above available stock | Allow negative stock or reject | Prevents overselling; MySQL concurrency test verifies one last-unit sale wins. | Research shows controlled backorders are required and separately modelled. |
| Apply customer payments oldest first | Choose invoice manually or allocate total due | Explicit user preference; allocation is recorded per invoice. | Customers need invoice-specific allocation or accounting rules require another order. |
| Human review of AI drafts | Auto-save or review, with manual fallback | AI extraction can be wrong and external service can fail; no automatic stock changes. | Measured reliability and controls justify a different workflow, while preserving auditability. |
| Estimated profit using current product cost | Current cost estimate or FIFO/weighted average | Explicit project choice for now; historical profitability can change when current cost changes. | Accurate historical cost of goods sold becomes a priority. |
| Exclude demo businesses from activation | Count all invoices or exclude demo activity | Sample invoices can inflate a real-use metric; events are tagged by demo business. | A more precise sample-vs-real activity model is available and validated. |
| Day 3 update | **Pending your account of the actual update** | **Record what arrived, when, how it changed priorities and why.** | **Complete from your real experience.** |

## AI usage log

The following rows are draft records based on visible collaboration, not a complete or final personal disclosure. Verify which tool, prompt, output and subsequent action you actually used; add the exact dates and other tools. Never include API keys or passwords.

| Deliverable | Tool / request | Work retained | What was changed, checked or rejected |
|---|---|---|---|
| Architecture and implementation | Codex assistant: help plan and implement the inventory application | FastAPI/MySQL approach and many code changes, subject to your review | Review git history and identify your own changes and validation. |
| Memo scanning | Codex assistant: troubleshoot Gemini and improve extraction/review | Draft-based workflow and manual fallback | User changed the configured model after availability problems; verify current model in deployment. |
| Analytics and demo data | Codex assistant: prepare assignment MVP requirements | Event tracking, funnel and separate demo seed | Automated checks run; public deployment and user validation pending. |
| Submission drafts | Codex assistant: prepare technical, QA, launch and demo material | These working drafts | User must verify assumptions, personal claims and missing evidence before submission. |

### Two required AI errors caught by you

1. **Pending your verified example:** quote or summarise what the AI said, why it was wrong or misleading, how you checked it, and what you changed.
2. **Pending your verified example:** use the same details for a second genuine case.

### Work done with the least AI help

**Pending your answer:** name the part you personally did with the least AI assistance and explain why. Do not invent an example. Include the actual history and decisions, even if the answer differs from these drafts.
