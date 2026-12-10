# Ololua Water Services MIS — Material 3 UI/UX & Architecture Guide

> **Copilot & Engineering Directive:** Apply this Material 3 (M3) tonal design system and UX architecture consistently across the entire **Ololua Water Services MIS** (`Dashboard`, `Meters`, `Meter readings`, `Invoices`, `Payments`, `Accounts > Operators`, `Accounts > Customers`, and `Settings`). The application must look and feel like a cohesive, production-grade native Android (Material 3) app—never a wireframe or draft covered in `1px` borders.

---

## 1. Core Material 3 Visual Language (Anti-Draft Rules)

1. **Tonal Surface Hierarchy Over Borders (No Wireframe Boxes):**
   - **Ban** stacking `1px` borders around every card, inner metric strip, table wrapper, and divider.
   - Establish depth and grouping using **Material 3 tonal surface steps**, generous whitespace, rounded corners, and clean typography:
     - `surface`: Base page canvas (`#f5f8fa` light / `#101418` dark)
     - `surface-container-low`: Primary cards, sidebar, bottom navigation (`#ffffff` light / `#171c21` dark)
     - `surface-container`: Search inputs, filter chips, secondary panels, inner metric strips (`#eef3f7` light / `#1d2329` dark)
     - `surface-container-high`: Hover states, focused inputs, location/meter tags (`#e4ebf0` light / `#252c34` dark)
   - Reserve subtle borders or outlines strictly for explicit outlined buttons (`btn-outlined`) or active focus rings.

2. **Consistent Shape Scale & Elevation:**
   - **Cards & List Items:** `16px–18px` border radius with soft ambient elevation (`0 2px 10px rgba(16, 35, 46, 0.045)`).
   - **Inner Strips / Inputs:** `12px` radius for form inputs and metric panels; `full` (`999px`) pill radius for search bars, buttons, filter chips, status badges, and active navigation indicators.

3. **Semantic Status Pills (High Legibility, Low Clutter):**
   - Use soft tonal pill badges (`border-radius: 999px`, `font-weight: 600–700`):
     - **Accepted / Paid / Verified:** Soft emerald tint (`#d7f3e3` bg / `#0f522d` text)
     - **Pending / Partially Paid:** Soft amber tint (`#ffefc2` bg / `#684600` text)
     - **Expired / Unpaid / Overdue:** Soft rose tint (`#ffdadb` bg / `#8c1519` text)
     - **Active (No Invite) / Cancelled / Neutral:** Tonal slate (`#e4ebf0` bg / `#3c464d` text)

---

## 2. Responsive Layout & Navigation Patterns

1. **Desktop (`>= 1024px`):**
   - Persistent borderless tonal navigation drawer on the left.
   - For creation + management workflows (**Operators**, **Customers**), stack the **Creation / Invitation card on top** and the **Searchable, Filterable Data Table below** (styled with borderless rows separated by `6px` vertical spacing rather than heavy grid lines).
2. **Mobile & Tablet (`< 1024px`):**
   - **Native Android Top App Bar** (`sticky`, clean title + contextual quick-action icon + user avatar pill) and **4-item Bottom Navigation Bar** (`Dashboard`, `Invoices`, `Payments`, `Customers`) with pill-shaped active indicators.
   - **Never squeeze multi-column tables onto small screens:** Automatically render a **vertical list of Material 3 cards** below `1024px`.
   - **No redundant mode tabs (`Invite` vs. `Manage`):** Land directly on the searchable, filterable vertical card list so operators can immediately inspect and act on records.
   - **Scroll-Reactive Extended FAB:** Provide a bottom-right Material 3 Extended Floating Action Button (`+ Invite Operator`, `+ New Customer`, or primary contextual action) that smoothly **hides when scrolling down** and **reappears when scrolling up** (or within `40px` of the top), opening a rounded bottom sheet (`24px` top radius with drag handle) for creation forms.

---

## 3. Search, Filtering & Action Clarity Across All Modules

1. **Unified Toolbar:**
   - Include a pill-shaped search input (`height: 42–44px`, `surface-container` fill, instant clear `×` button) paired with horizontally wrapping **M3 Filter Chips** (`All`, status filters, and view/sort toggles) plus a live result count indicator.
2. **Zero Dead Actions (`—` Banned):**
   - Every row and mobile card must expose clear, state-driven actions (e.g., `Manage`, `Record payment`, `Request M-Pesa`, `Resend`, `Revoke`, `Resend Invite`, `Remove`, `Details`).

---

## 4. Module-Specific UX Rules

### A. Accounts (`Accounts > Operators` & `Accounts > Customers`)
- **Navigation:** Remove any standalone `Invitations` nav item; use two distinct destinations: **Operators** and **Customers**.
- **Operators:**
  - Requires **Full Name**, **Email (required)**, and **Operator Role** (`Administrator`, `Billing Officer`, `Meter Reader`).
  - Triggers a verification email immediately upon creation (`Pending`), transitions to `Accepted` once verified (showing `Manage`), or `Expired` (`Resend Invite` / `Remove`—archiving/dismissing the expired record while preserving audit history).
- **Customers:**
  - **Email is optional:** Customers without email credentials must be creatable immediately without friction (`Active (No Invite)`).
  - Provide an optional *"Send portal verification & invite email"* toggle that activates only when a valid email is entered (`Pending Invite` → `Verified / Active` or `Invite Expired`).

### B. Invoices (Multi-Meter & Multi-Location Billing)
- A single customer can own multiple meters at different locations billed independently (e.g., `At work · MTR_005`, `At father's home · MTR_004`, `At home · MTR_002`, `At church · MTR_001`).
- **Lead with Location & Meter context:** Display a prominent tonal pill tag (`Location · Meter ID`) on every invoice card and table row so operators verify the exact site before recording payment or sending an M-Pesa STK prompt.
- **Customer Grouping Toggle:** Provide a `Group by Customer` chip/toggle alongside status filters (`All statuses`, `Unpaid`, `Partially paid`, `Paid`, `Overdue`, `Cancelled`) so staff can view either a chronological feed or all meters and open balances grouped under each customer.

### C. Meters, Meter Readings, Payments & Dashboard
- Apply the exact same borderless tonal surface hierarchy, pill search bar, status filter chips, desktop table / mobile vertical card list switch at `1024px`, and scroll-reactive FAB/bottom sheet pattern across **Meters**, **Meter readings**, **Payments**, and **Dashboard** summary cards.

---

## 5. Implementation Checklist for Copilot

- [ ] Inspect existing theme tokens, Tailwind/CSS variables, layout shells, and shared UI primitives (`Card`, `Table`, `Badge`, `Button`, `Input`, `Dialog/Sheet`) before editing.
- [ ] Replace heavy `border` / `divide-y` utilities on cards, tables, and summary strips with Material 3 tonal surface tokens and spacing.
- [ ] Ensure every list view supports live search, status filter chips, desktop table (`>= 1024px`), mobile vertical card list (`< 1024px`), and a scroll-reactive FAB/bottom sheet where creation actions apply.
- [ ] Preserve existing API contracts, authentication guards, and historical audit records.
