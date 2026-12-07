# MARKETLENS – PREMIUM HOME SCREEN REDESIGN
## Dark Glassmorphism | Minimal Trading Terminal | Open-Center Layout

### 1. Project Objective

Upgrade the existing MarketLens application's home screen into a premium, minimal financial trading environment.

The design must follow the application's established visual identity:

- Premium dark trading interface.
- Modern glassmorphism.
- Green and red financial indicators.
- Minimal floating information panels.
- Clean typography.
- Subtle animations.
- Large unobstructed central background.

The home screen must feel like a professional stock market terminal, not a conventional SaaS analytics dashboard.

**Most important requirement:** Preserve maximum empty space in the center of the screen. The center must remain visually open so the existing application background, particles, gradients, or other background effects can be appreciated.

Do not introduce unnecessary dashboard cards into the central area.

---

### 2. First Step – Inspect the Existing Application

Before making changes:

1. Inspect the complete frontend structure.
2. Identify the existing home screen and routing.
3. Inspect the current sidebar and navigation implementation.
4. Identify the existing theme variables, fonts, colors, and reusable components.
5. Identify existing stock search, watchlist, market news, paper trading, and algorithmic strategy APIs.
6. Inspect existing background effects, animations, and chart components.

Reuse existing components and services wherever possible.

Do not:
- Rebuild the application.
- Replace the existing TradingView integration.
- Create duplicate APIs.
- Change existing authentication.
- Break existing routes or sidebar navigation.
- Introduce mock financial data into production.

---

### 3. Design Language – MarketLens Theme

Use the existing MarketLens dark glassmorphism design system.

#### Color palette

| Element | Color |
|---|---|
| Main background | #080D14 |
| Secondary background | #0D151D |
| Glass card | rgba(255,255,255,0.045) |
| Glass border | rgba(255,255,255,0.09) |
| Primary text | #F1F5F9 |
| Secondary text | #94A3B8 |
| Muted text | #64748B |
| Bullish / Profit | #16C784 |
| Bearish / Loss | #EA3943 |
| Accent blue | #4C9AFF |
| Warning | #F5B942 |
| Purple | #9B8AFB |

#### Glassmorphism specifications

- Use translucent backgrounds.
- Apply approximately 16–24px backdrop blur to floating cards.
- Use thin, subtle borders.
- Apply soft shadows.
- Use rounded corners between 12px and 18px.
- Avoid strong glowing borders.
- Avoid excessive gradients.
- Avoid making every component look like a separate large card.

The overall appearance should be elegant, restrained, and consistent.

---

### 4. Main Layout – Open-Center Floating Environment

Use a three-region layout:

- Left: News and Paper Trading.
- Center: Maximum open background space.
- Right: Watchlist and Strategy Performance.

Keep the top search and clock separate from the side information panels.

#### Layout illustration

```text
┌──────────────────────────────────────────────────────────────┐
│ MarketLens                                                    │
│                                                               │
│        [ GLOBAL STOCK SEARCH ]          [ CLOCK + DATE ]      │
│                                                               │
│ ┌────────────────┐                         ┌────────────────┐ │
│ │ MARKET NEWS    │                         │ WATCHLIST      │ │
│ │                │                         │                │ │
│ │ Headline 1     │                         │ Stock 1        │ │
│ │ Headline 2     │      OPEN CENTRAL       │ Stock 2        │ │
│ │ Headline 3     │      BACKGROUND         │ Stock 3        │ │
│ │ Headline 4     │      MAXIMUM SPACE     │ Stock 4        │ │
│ │ Headline 5     │                         │                │ │
│ │                │                         │                │ │
│ └────────────────┘                         └────────────────┘ │
│                                                               │
│ ┌────────────────┐                         ┌────────────────┐ │
│ │ PAPER TRADING  │                         │ STRATEGY       │ │
│ │                │                         │ PERFORMANCE    │ │
│ └────────────────┘                         └────────────────┘ │
│                                                               │
└──────────────────────────────────────────────────────────────┘
```

The illustration represents the desired positioning, not fixed dimensions.

#### Center-space priority

The center must occupy the majority of the available content width.

- Target approximately 55–65% of the content width for the central open region.
- Keep left and right information panels compact.
- Use approximately 220–270px side panels on larger desktop screens, adjusting to available width.
- Do not add a central market chart, large welcome banner, portfolio card, or promotional content.
- Do not use opaque full-width containers behind the layout.
- Keep the central background visible from top to bottom.

If the application already has an animated background, retain it and ensure the panels do not obscure it unnecessarily.

---

### 5. Top Center – Global Stock Search

Create a long, elegant search bar positioned near the top center.

Placeholder:

"Search stocks, companies, or symbols..."

Features:
- Search NSE and BSE instruments.
- Search using company names and ticker symbols.
- Display matching company name, ticker, exchange, and latest available price.
- Include a search icon.
- Provide keyboard navigation.
- Support Enter to select a result.
- Clicking a result opens its existing stock details or chart page.
- Include loading, empty, and error states.

Design:
- Dark translucent glass background.
- Subtle border.
- Rounded corners.
- Smooth focus animation.
- Subtle green accent on focus.
- Compact search result dropdown.

Reuse the existing stock search functionality.

---

### 6. Top Right – Clock and Date Widget

Place a small floating clock container at the upper-right corner.

Display:

- Current time in 12-hour format.
- AM/PM.
- Day of the week.
- Full date.
- IST timezone.

Example:

08:42 PM
Friday
04 December 2026
IST – India

Requirements:
- Use the real current system time.
- Use Asia/Kolkata timezone.
- Update every second.
- Automatically update weekday and date.
- Use tabular numerals for consistent clock alignment.

Design the clock as a compact glass panel, not a large dashboard card.

---

### 7. Left Side – Market News

Create a compact floating Market News panel.

Display exactly five latest general financial news headlines.

Each news item should include:
- Headline.
- News source.
- Publication time.
- Small category indicator where available.

Design:
- Compact vertical list.
- Small typography.
- Subtle separators.
- Headline hover interaction.
- Green or blue category accents.
- No oversized news images.

Interactions:
- Clicking a headline opens the original article.
- Show the latest available news.
- Avoid duplicate headlines.
- Clearly distinguish stale or unavailable news.

Keep the panel narrow so it does not reduce central empty space.

---

### 8. Left Bottom – Paper Trading Summary

Place a compact Paper Trading widget below Market News.

Display:
- Virtual account balance.
- Today's simulated P&L.
- Open positions count.
- Total completed paper trades.

Use green for positive P&L and red for negative P&L.

Add a small link or action to open the existing Paper Trading page.

Important:
- Use actual paper trading account data.
- Clearly identify the figures as simulated.
- Do not mix real brokerage holdings with paper trading positions.

---

### 9. Right Side – Watchlist

Create a compact floating Watchlist widget.

Display a configurable number of the user's watchlist stocks.

Each stock row should contain:
- Ticker symbol.
- Latest available price.
- Absolute price change.
- Percentage change.

Example layout:

RELIANCE          ₹1,542.30
                  +1.24%

TCS               ₹3,210.50
                  -0.82%

INFY              ₹1,680.20
                  +0.65%

Visual rules:
- Green for positive movement.
- Red for negative movement.
- Neutral color for unchanged movement.
- Use tabular numerals.
- Keep price and percentage alignment consistent.
- Avoid large charts and unnecessary visual elements.

Interactions:
- Clicking a stock opens its existing stock details/chart page.
- Provide a View All Watchlist action.
- Display data timestamps and stale indicators when applicable.

Use existing Zerodha/Kite or configured market-data integrations according to the application's current data architecture.

---

### 10. Right Bottom – Strategy Performance

Create a compact Algorithmic Strategy Performance widget.

Display:
- Total active strategies.
- Combined simulated P&L.
- Win rate.
- Completed trades.
- Running strategies.

Use subtle performance visualization, such as a tiny sparkline, only if actual historical performance data is available.

Use:
- Green for positive simulated performance.
- Red for negative simulated performance.
- Neutral styling for strategy counts and metadata.

Add a View Algo Dashboard action.

Important:
- Separate paper trading performance from live trading performance.
- Clearly identify whether figures are backtested, paper-traded, or live.
- Never combine these performance categories without clear labels.
- Do not display invented win rates or returns.

---

### 11. Background and Visual Environment

The background is a major design element of this home screen.

Preserve and enhance the existing MarketLens background.

Preferred appearance:
- Deep navy-black base.
- Very subtle radial gradients.
- Minimal ambient lighting.
- Subtle particle effects if already supported.
- Optional slow-moving background effects.
- No distracting animations.

The central area should remain mostly free from UI elements.

The background must remain visible through the center without being covered by large panels or overlays.

Do not add a large central logo or welcome message.

---

### 12. Interaction and Animation

Use subtle, professional animations:

- Floating panels fade in smoothly.
- Cards have a slight hover lift.
- Search focus has a subtle accent transition.
- Stock price changes can use a brief update highlight.
- News items have restrained hover states.
- Clock updates smoothly.

Avoid:
- Excessive motion.
- Flashing green/red effects.
- Large scale animations.
- Heavy continuous animation that affects performance.

Respect prefers-reduced-motion settings.

---

### 13. Responsive Design

Desktop:
- Preserve maximum central open space.
- Keep news and paper trading on the left.
- Keep watchlist and strategy performance on the right.

Laptop:
- Reduce side panel widths.
- Keep the center as the priority.
- Allow compact information density.

Tablet:
- Make side panels collapsible.
- Keep search accessible.
- Avoid forcing three narrow columns.

Mobile:
- Use a compact search and clock arrangement.
- Convert side panels into expandable sections.
- Maintain readable stock prices and news headlines.
- Do not squeeze the desktop layout into a mobile screen.

---

### 14. Technical Implementation Requirements

Use the existing project stack and conventions.

- Reuse existing React components.
- Reuse existing API services and hooks.
- Reuse the current theme system.
- Keep components modular.
- Avoid unnecessary dependencies.
- Maintain TypeScript types.
- Add loading, empty, stale, and error states.
- Keep data fetching efficient.
- Prevent unnecessary component re-renders.
- Maintain accessibility and keyboard navigation.

Suggested component organization, adapted to the existing repository:

```text
Home/
├── HomePage.tsx
├── components/
│   ├── GlobalStockSearch.tsx
│   ├── MarketClock.tsx
│   ├── MarketNewsPanel.tsx
│   ├── PaperTradingSummary.tsx
│   ├── WatchlistPanel.tsx
│   └── StrategyPerformancePanel.tsx
└── styles/
    └── home-dashboard.css
```

Do not create duplicate components if equivalent reusable components already exist.

---

### 15. Final Acceptance Criteria

The implementation is complete only when:

1. The home screen follows the existing MarketLens dark glassmorphism theme.
2. The global search is positioned at the top center.
3. The 12-hour clock and date are positioned at the top right.
4. Exactly five news headlines appear in the left panel.
5. Paper Trading appears below Market News.
6. The Watchlist appears on the right.
7. Strategy Performance appears below Watchlist.
8. The central background remains maximally unobstructed.
9. Green and red colors are used consistently for financial movements.
10. All widgets use real existing application data.
11. No existing routes or integrations are broken.
12. The layout works on desktop, laptop, tablet, and mobile.
13. No fake market data or fabricated strategy performance is introduced.

**Final design direction:**

Create a clean, premium, dark financial terminal with small floating glass panels around the screen edges and a large, visually attractive, unobstructed central background.

The information panels should support the trading experience without becoming the visual focus. The background and open center must dominate the home screen.