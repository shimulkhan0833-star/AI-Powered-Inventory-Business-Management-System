# Pilot launch and user-facing material

## Proposed launch plan

This is a hypothesis-driven draft, not a conclusion from the missing pilot data. Proposed audience: small Bangladesh retailers who maintain stock and allow customers to buy on credit. Confirm the target and channel economics with the data and interviews before release.

**Positioning:** For small shop owners who need a practical view of stock and customer dues, Oleyn Stock records purchases, sales and payments in one place, with a reviewable AI purchase-memo draft.

**English:** “Keep track of your stock, sales and customer dues in one place.”

**Bangla:** “এক জায়গায় আপনার দোকানের পণ্য, বিক্রি ও বকেয়ার হিসাব রাখুন।”

### Illustrative BDT 150,000 budget

| Channel or activity | BDT | Measurement and assumption |
|---|---:|---|
| Field-agent demonstrations and onboarding | 60,000 | Record spend, demos, signups and qualifying activations per agent. |
| Local merchant groups and community events | 30,000 | Track source using a sign-up question or tagged link. |
| Digital outreach tests | 30,000 | Track campaign spend and verified business signups. |
| Support, training and help material | 20,000 | Track onboarding assistance and time to resolution. |
| Contingency | 10,000 | Release only after reviewing early results. |
| **Total** | **150,000** | |

Planning scenario: if 150 unique non-demo businesses qualify as activated, overall cost per activated account is 150,000 / 150 = **BDT 1,000**. This is an assumption, not a forecast validated by historical data. Channel-level cost per activation = attributed channel spend / unique qualifying activated businesses; avoid double counting and report unattributed signups. Exclude sample/demo activity.

| Time | Actions and team needs |
|---|---|
| Weeks −2 to −1 | Verify public deployment, demo accounts and support process; train field agents; prepare a short sales script and help article; establish event definitions and baseline. |
| Launch week | Run a controlled pilot with field-agent demos. Support records problems and manual workarounds. Sales captures objections and lead source. |
| Weeks +1 to +2 | Review activation and customer feedback weekly; fix blockers; adjust onboarding material. |
| Weeks +3 to +4 | Review mature cohorts, spend and retention; decide whether to expand, revise or pause. |

Proposed day-30 go/no-go targets, to agree with stakeholders before launch: at least 150 qualified activated businesses, total cost per activated business at most BDT 1,000, no unresolved critical cross-tenant or stock-integrity issue, and at least 60% of activated accounts completing a further real sale in the following 14 days. Stop or rethink if a critical data-integrity/security issue occurs, or if activation cost exceeds BDT 1,500 after sufficient volume. The 72-hour activation cohort matures after three days; a full 14-day follow-up needs additional observation time for late signups. Targets are assumptions, not results.

### Feedback loop

Use a shared issue tracker (for example GitHub Issues) as the source of truth. Support logs WhatsApp and support issues; sales logs call feedback; the product manager reviews app reviews weekly. Tag each with source, date, account ID, segment, theme, severity, affected workflow, and link to evidence, avoiding unnecessary personal details. Weekly, group duplicates, count distinct affected accounts and commercial impact, review severity, assign an owner and respond through the original channel. Protect privacy and restrict access to account-level data. Consider an important individual request through its value, effort and strategic fit alongside the broader pattern; do not treat one loud account as representative.

## Help: record a sale and payment

1. Sign in to your business and open **Sales**.
2. Select an existing customer or add a new one.
3. Select products and quantities. Check the total and enter the amount paid now.
4. Select **Complete sale**. The invoice is saved and available stock decreases. Any unpaid amount becomes due.
5. To record a later payment, open **Customers & dues**, find the customer and enter the amount paid. The system applies it to the oldest outstanding invoices first.

If there is not enough stock, correct the quantity or update the stock through an authorised owner. Check the transaction before retrying if your connection fails.

## FAQ

**Who can see purchase costs and profit?** Owners. The server does not return these fields to salespeople in the supported views.

**Can I sell on credit?** Yes. Enter the amount paid at the sale; the remainder is due to the customer.

**Can a customer pay part of the total due?** Yes. Record a payment in Customers & dues; it is allocated to the oldest unpaid invoices first.

**Does scanning a purchase memo automatically save stock?** No. Review the extracted draft, choose the matching products and save the purchase yourself.

**What if memo scanning fails?** Enter the purchase manually. Check the memo and quantities before saving.
