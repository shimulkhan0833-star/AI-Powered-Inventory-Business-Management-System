# Demo recording and interview practice

## Before recording

- Run the app and prepare safe, fictional demo data; check that owner and salesperson accounts work. Never show passwords, API keys, your `.env` file, or real customer information.
- Use a sample purchase memo you are permitted to share. Check the Gemini configuration and test the manual fallback in advance.
- Turn on your camera and microphone, share the application window, and record 3–5 minutes in your own voice. If demonstrating locally, say so; do not describe it as a public deployment.
- Use the flow below as a guide; speak naturally and adjust timings. Record a new take if a step fails unexpectedly, or explain the actual result accurately.

## Suggested 4-minute script

**0:00–0:25 — Problem and product.** “Small shops need to keep stock and customer dues consistent. Oleyn Stock records purchases, sales and payments and helps an owner review purchase memos.” Introduce yourself on camera. This is a product hypothesis until validated with the missing data.

**0:25–1:10 — Owner and inventory.** Sign in as owner. Show a product, quantity and stock movement history. Explain that movements record changes and the current balance is updated as part of the same transaction. Briefly show purchases and the owner-only cost information.

**1:10–1:50 — AI-assisted purchase.** Upload the sample memo. Show the image beside the extracted draft. Check and correct the fields and select matching products before saving. Explain that AI produces an untrusted draft and the owner decides what to save. If the AI is unavailable, say so and use manual purchase entry instead.

**1:50–2:50 — Salesperson and credit.** Log out and sign in as salesperson. Select a customer and a product, enter a quantity and a partial payment, then complete the sale. Show the invoice and customer due. Record a later payment and show the updated due. Do not claim that data is hidden solely because of the screen; explain that server-side access checks enforce the roles.

**2:50–3:25 — One thing goes wrong.** Attempt to sell more than the available stock, show the actual error, correct the quantity and explain that the server rejects the invalid sale without saving partial changes. Do not deliberately harm real data.

**3:25–4:00 — Design and limits.** Explain that FastAPI serves the interface and API, MySQL stores shared tables scoped by `business_id`, and Gemini assists with memo extraction. Mention that profit uses current purchase cost as an estimate, and that public deployment and further validation are still needed if they remain pending.

## Practice questions

Answer aloud without AI, then check your understanding against the code and notes.

1. What user problem does this application address, and what evidence would validate it?
2. What is multi-tenancy? How is `business_id` different from `product_id`?
3. What prevents a salesperson from seeing purchase cost through the API?
4. What happens in the database when a sale is completed?
5. How do you handle two salespeople trying to sell the final unit at once?
6. Why do we keep stock movements as well as the current stock quantity?
7. What is an idempotency key, and what happens when a request is retried?
8. How is customer due calculated, and how is a payment allocated?
9. What happens if Gemini extracts a wrong value or is unavailable?
10. Why is estimated gross profit not the same as cash received or net profit?
11. What do the 72-hour activation funnel and its demo exclusion measure? What do they not prove?
12. What would you improve before public production use? What did you personally do and verify?

**Video link:** pending your recording. **Practice completed:** pending your own practice.
