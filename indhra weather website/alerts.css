/* Core Layout & Theme Palette matching INDRA UI */
:root {
    --bg-dark: #0f1622;
    --bg-sidebar: #131b2a;
    --bg-card: #182335;
    --text-main: #ffffff;
    --text-muted: #7e8b9b;
    --accent-blue: #00a3ff;
    --color-critical: #ff4a5a;
    --color-warning: #ffaa00;
    --color-advisory: #00cd98;
    --border-color: #223147;
}

* {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
    font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
}

body {
    background-color: var(--bg-dark);
    color: var(--text-main);
    overflow-x: hidden;
}

.container {
    display: flex;
    min-height: 100vh;
}

/* Sidebar Styling */
.sidebar {
    width: 260px;
    background-color: var(--bg-sidebar);
    display: flex;
    flex-direction: column;
    padding: 24px;
    border-right: 1px solid var(--border-color);
}

.logo-section {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 40px;
}

.logo-icon {
    font-size: 28px;
    color: var(--accent-blue);
}

.logo-section h2 {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: 0.5px;
}

.logo-section p {
    font-size: 11px;
    color: var(--text-muted);
}

.nav-menu {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex-grow: 1;
}

.nav-menu a {
    display: flex;
    align-items: center;
    gap: 14px;
    color: var(--text-muted);
    text-decoration: none;
    padding: 12px 16px;
    border-radius: 8px;
    font-size: 14px;
    transition: all 0.2s ease;
}

.nav-menu a:hover, .nav-menu a.active {
    color: var(--text-main);
    background-color: var(--bg-card);
}

.nav-menu a.active {
    box-shadow: inset 4px 0 0 var(--accent-blue);
}

.footer-credit {
    font-size: 11px;
    color: var(--text-muted);
    text-align: center;
    padding-top: 20px;
}

/* Main Workspace */
.main-content {
    flex-grow: 1;
    padding: 40px;
    background-color: var(--bg-dark);
}

.content-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 32px;
}

.header-title h1 {
    font-size: 28px;
    margin-bottom: 6px;
}

.header-title p {
    color: var(--text-muted);
    font-size: 14px;
}

.header-time {
    text-align: right;
}

.header-time p {
    color: var(--accent-blue);
    font-size: 13px;
    font-weight: 600;
    margin-bottom: 4px;
}

/* Summary Cards Grid */
.stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 20px;
    margin-bottom: 32px;
}

.stat-card {
    background-color: var(--bg-card);
    border-radius: 12px;
    padding: 24px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-left: 5px solid transparent;
}

.stat-card.critical { border-left-color: var(--color-critical); }
.stat-card.warning { border-left-color: var(--color-warning); }
.stat-card.advisory { border-left-color: var(--color-advisory); }

.stat-info .stat-label {
    font-size: 13px;
    color: var(--text-muted);
    display: block;
    margin-bottom: 8px;
}

.stat-info .stat-value {
    font-size: 32px;
    font-weight: 700;
}

.stat-icon {
    font-size: 28px;
    opacity: 0.8;
}

.stat-card.critical .stat-icon { color: var(--color-critical); }
.stat-card.warning .stat-icon { color: var(--color-warning); }
.stat-card.advisory .stat-icon { color: var(--color-advisory); }

/* Table Container & Filter Toolbar */
.alerts-section {
    background-color: var(--bg-card);
    border-radius: 12px;
    padding: 24px;
}

.section-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20px;
}

.filter-controls {
    display: flex;
    gap: 8px;
}

.filter-btn {
    background: transparent;
    border: 1px solid var(--border-color);
    color: var(--text-muted);
    padding: 6px 14px;
    border-radius: 20px;
    cursor: pointer;
    font-size: 13px;
    transition: all 0.2s;
}

.filter-btn:hover, .filter-btn.active {
    background-color: var(--accent-blue);
    color: var(--text-main);
    border-color: var(--accent-blue);
}

.alerts-table-container {
    overflow-x: auto;
}

.alerts-table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
}

.alerts-table th, .alerts-table td {
    padding: 16px;
    border-bottom: 1px solid var(--border-color);
    font-size: 14px;
}

.alerts-table th {
    color: var(--text-muted);
    font-weight: 600;
    text-transform: uppercase;
    font-size: 12px;
    letter-spacing: 0.5px;
}

/* Dynamic Badge Styling */
.badge {
    padding: 4px 10px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    display: inline-block;
}

.badge.critical { background-color: rgba(255, 74, 90, 0.15); color: var(--color-critical); }
.badge.warning { background-color: rgba(255, 170, 0, 0.15); color: var(--color-warning); }
.badge.advisory { background-color: rgba(0, 205, 152, 0.15); color: var(--color-advisory); }

.status-active {
    color: var(--color-critical);
    font-weight: 600;
}

.status-monitored {
    color: var(--text-muted);
}