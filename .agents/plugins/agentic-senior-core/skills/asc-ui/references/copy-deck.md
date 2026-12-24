# Page Copy Deck & Data Assignment Protocol

Before writing JSX, TSX, HTML, Vue, Svelte, or Blade markup for any page or multi-section view, establish text purity and region ownership up front.

---

## 1. Lock One Page Language & Terminology Glossary First

Declare one explicit page language (`id` or `en`) and one canonical term per business entity before drafting strings:

```
Page Language: <id | en>
Glossary: invoice -> "Faktur" (never "Tagihan" or "Invoice") | customer -> "Pelanggan" (never "Klien" or "Customer")
```

Rules:
- Every visible heading, subtitle, button label, placeholder, table empty state, loading label, error message, and confirmation dialog MUST use the locked language.
- Never write bilingual mixed strings (e.g., `"Tambah New Item"`, `"Daftar Work Order"`, `"Failed memuat data"`).
- Never switch languages on secondary states (e.g., Indonesian main table with English `"Loading..."`, `"No data found"`, or `"Submit"`).
- Exempted tokens: short universal terms (`ID`, `Email`, `Status`, `Total`, `Unit`, `API`, `CSV`, `PDF`, `URL`) and exact column names explicitly requested in user prompt backticks (e.g., `` `Order ID` ``).

---

## 2. Author the Copy Deck & Slot Contracts Before Markup

Apply word budgets and human-clarity patterns per UI slot:

| UI Slot | Required Pattern & Budget | Avoid | Prefer |
| :--- | :--- | :--- | :--- |
| **Primary CTA** | `Verb + Specific Object` (<= 3 words) | `Submit`, `OK`, `Proses`, `Click Here` | `Simpan faktur`, `Revoke key` |
| **Heading** | Task/entity title, front-loaded (<= 6 words) | Vague slogans or long sentences | `Daftar Inspeksi Unit` |
| **Confirmation Dialog** | Name the object + consequence + explicit button pair | `"Apakah Anda yakin?"` (`Ya` / `Tidak`) | `"Hapus faktur #1042? Data tidak bisa dipulihkan."` (`Tetap simpan` / `Hapus faktur`) |
| **Error Message (NN/g)** | What failed + why + next action (<= 18 words, blame-free) | `"Input tidak valid"`, `"Terjadi kesalahan"`, `"Something went wrong"` | `"Gagal menyimpan jadwal. Tanggal selesai harus sesudah tanggal mulai."` |
| **Empty State** | 1 factual sentence + 1 action trigger (<= 18 words) | `"Tidak ada data ditemukan."` | `"Belum ada data inspeksi unit."` + `Tambah Inspeksi` |
| **Loading State** | Name the active operation | `"Memuat..."` / `"Loading..."` | `"Menyimpan faktur..."`, `"Exporting CSV..."` |
| **Form Helper** | State constraint *before* user makes an error | Silent field until error fires | `"Minimal 8 karakter dengan angka."` |

Write a compact Copy Deck table listing every static UI string before writing component tags:

| Slot | Final Copy | Data Field |
| :--- | :--- | :--- |
| `PageHeader.title` | `Daftar Inspeksi Unit` | — |
| `PageHeader.subtitle` | `Pantau hasil pemeriksaan armada alat berat.` | — |
| `PrimaryCTA` | `Tambah Inspeksi` | — |
| `Summary.label` | `Total Skor Risiko` | `summary.totalRiskScore` |
| `EmptyState` | `Belum ada data inspeksi unit.` | — |
| `ErrorState` | `Gagal memuat daftar inspeksi. Muat ulang halaman.` | `retryAction` |

Constraints:
- Component code MUST only emit static strings declared in the Copy Deck.
- Never duplicate multi-word labels or descriptions across headers, banners, and empty cards.

### 1-Pass Self-Critique Gate (Before JSX/HTML)
Check high-risk strings (Primary CTA, Dialog, Error, Empty State) against 4 dimensions (*Clarity*, *Actionability*, *Empathy & Consequence*, *Economy*) and two quick tests:
1. **2-Second Scan Test:** Are the key words front-loaded at the start of the heading, button, or error?
2. **Say-It-Out-Loud Test:** Does it sound like a calm human colleague rather than a robot, bureaucrat, or marketer?
3. **Contextless User Test:** If a user sees this text with zero knowledge of internal code or prompts, do they know exactly what happens next?

---

## 3. Data Assignment Table (1 Field -> 1 Region)

Prevent data echoing and repeated summary stats by locking every computed or record field to a single DOM region:

| Data Field | Single Assigned Region | Prohibited Mirror |
| :--- | :--- | :--- |
| `summary.totalRiskScore` | Summary header strip only | Do not repeat inside table footer or detail drawer |
| `row.unitName` | Main table column only | Do not echo in subtitle or secondary side card |

Constraints:
- Keep exactly one `<h1>` per page (via `PageHeader` or top section title).
- Keep exactly one solid primary action button per viewport region (`bg-primary`). Move extra row or secondary triggers to quiet outline buttons or overflow menus.

---

## 4. Zero System Narration, Prompt Leakage & Developer Jargon

Prompts often specify internal formulas, backend mechanisms, or architecture instructions. Never copy those implementation details into end-user UI strings.

| Defect Class | Prohibited Example | Compliant End-User Replacement |
| :--- | :--- | :--- |
| Self-narrating chrome (`System-Centered Copy`) | `"Halaman ini menampilkan daftar inspeksi unit"`, `"Digunakan untuk mengelola data"`, `"This page lists work orders"` | Omit filler or state action directly: `"Daftar Inspeksi Unit"` |
| Prompt / formula leakage (`Instruction-to-UI Leakage`) | `"Perhitungan ini menggunakan perkalian bobot x faktor risiko 1.5 lalu dibulatkan ke atas"` | Show domain label and number only: `"Skor Risiko"` |
| Developer / runtime jargon (CWE-209) | `"NullReferenceException saat memuat"`, `"SQLSTATE[23000]"`, `"HTTP 500"`, `"req.body invalid"` | Actionable plain prose: `"Gagal memuat data inspeksi. Coba lagi."` |

---

## 5. Single Source of Truth for Measured Values (UI & Docs)

Classify every number before rendering it into JSX, HTML, or landing copy:

1. **Measured or Computed Counts (Derive from SSOT):** Package versions, catalog/host/rule counts, benchmark metrics, and totals MUST be read from one authoritative constant, manifest, or `items.length` rather than hardcoded repeatedly in hero, table, and footer copy.
2. **Design Definitions (Static Allowed):** Deliberate structural choices that are true by design (e.g., `6-step Decision Ladder`, `4 tiers`) may be written directly.
3. **Unbacked Figures (Never Invent):** If no authoritative source exists and generating one is unjustified, omit the exact number or use qualitative wording instead of guessing counts or percentages.
