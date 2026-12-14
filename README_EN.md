# Cent

[简体中文](./README.md) | English

> You might only need an accounting software.

[![License: CC BY-NC-SA 4.0](https://img.shields.io/badge/License-CC%20BY--NC--SA%204.0-green.svg)](https://creativecommons.org/licenses/by-nc-sa/4.0/)
[![Build](https://img.shields.io/badge/build-passing-brightgreen.svg)]()
[![PWA](https://img.shields.io/badge/PWA-supported-blue.svg)]()
[![GitHub Repo](https://img.shields.io/badge/data-storage_on_GitHub-black?logo=github)]()

[![App Store](https://img.shields.io/badge/App%20Store-000000?style=for-the-badge&logo=apple&logoColor=white)](https://apps.apple.com/cn/app/id6764264950)
[![Google Play](https://img.shields.io/badge/Google%20Play-1A4731?style=for-the-badge&logo=googleplay&logoColor=white)](https://play.google.com/store/apps/details?id=com.glink25.dailycent)
[![Android APK](https://img.shields.io/badge/Android%20APK-24292F?style=for-the-badge&logo=github&logoColor=white)](https://github.com/glink25/Cent/releases/latest)

Cent is a **completely free, open-source, collaborative accounting Web App**,  
with cross-platform sync via **GitHub/Gitee, WebDAV, or S3-compatible storage** and support for local offline ledgers.

🌐 **[Learn about Cent](https://www.linkai.work/en/cent)**

🔗 **Live Demo**: [https://cent.linkai.work](https://cent.linkai.work)  
💾 **Open Source Repository**: [https://github.com/glink25/Cent](https://github.com/glink25/Cent)  
📖 **Blog**: [https://glink25.github.io/tag/Cent/](https://glink25.github.io/tag/Cent/)  

---

## 📈 Feature Preview

| Feature | Screenshot |
|------|------|
| Two-Level Categories & Tag Management | ![Category Example](https://glink25.github.io/post-assets/mgucw881-cent-accountting.jpg) |
| Custom Tags | ![Tag Example](https://glink25.github.io/post-assets/mgucw884-cent-tag-1.jpg) |
| Statistics and Analysis View | ![Statistical Analysis](https://glink25.github.io/post-assets/mgucw884-cent-stat.jpg) |
| Budget Management | ![Budget View](https://glink25.github.io/post-assets/mgucw884-cent-budget.jpg) |
| GitHub Collaboration | ![Collaboration Feature](https://glink25.github.io/post-assets/mgucw884-github-collaborator.jpg) |

>  **Latest Update**: Cent Web 3.0 brings **interactive widgets**, an updated AI Assistant and Zen mode, Google Maps support, and image previews for bill attachments.

---

## ✨ Features

### 💾 Fully Self-Contained Data
Keep your ledger data in a private GitHub/Gitee repository, on WebDAV or S3-compatible storage, or entirely on your device. Use GitHub Collaborators for **multi-user collaboration**. **Incremental sync** transfers only changed data to reduce sync time.

### 🤖 AI-Powered Experience
Long press the recording button for **Voice Recording**, where AI automatically parses amounts, categories, and notes. Configure OpenAI-compatible APIs for intelligent bill analysis, budget suggestions, annual summaries, and **smart predictions** based on historical data.

### 💱 Multi-Currency & Scheduled Billing
Supports 30+ international currencies plus custom currencies, with real-time automatic exchange rate conversion. Perfect for international travel and cross-border transactions. Create **scheduled billing** templates for subscriptions and auto-renewals.

### 📊 Statistics & Visualization
Multi-dimensional filtering and trend analysis, custom analysis views, budget management with progress monitoring. **View spending footprints on a map** with AMap or Google Maps on the web.

Web map settings can store both providers and let you choose the default. For Google Maps, enable billing and the Maps JavaScript API in Google Cloud, create a browser API key with website and API restrictions, and create a JavaScript map ID. Enter both values in Cent, select Google Maps, and save. [API key guide](https://developers.google.com/maps/documentation/javascript/get-api-key) · [Map ID guide](https://developers.google.com/maps/documentation/javascript/advanced-markers/start)

The upgrade preserves existing bill coordinates. Some older locations picked on AMap may appear offset. Open the bill and pick the location again to correct it.

### 🧩 Widget API 2.0
Cent Web supports **interactive JavaScript widgets** with buttons, forms, and dialogs. Accounts and Transfers calculates balances and shows activity based on your ledger, with support for opening balances, cross-currency transfers, and fees.

Browse examples and usage guides in [Widget Showcase](https://github.com/glink25/Cent/discussions/categories/widget-showcase). To install a widget, copy its source, go to Settings → Book Settings → Widget Settings, and choose Add Widget. Paste the code, review the permissions, save, and turn on Show in Home. To share your own widget, post its source, use case, installation steps, and screenshots in the showcase.

Widgets can share settings across a ledger and generate categories, tags, and statistics views dynamically. Existing 1.x scripts must be upgraded to 2.0 to run. [API documentation](./apps/cent/src/components/widget/core/WIDGET_V2_API.md) · [Example source](./apps/cent/src/components/widget/examples/accounts.js)

### Connect Codex to Cent!

You can now use Codex or Claude to analyze and update your Cent ledger directly.

```sh
# Install the Codex skill
npx -y @glink25/cent-cli skill install --agent codex
```

```sh
# List bills. Replace ./my-ledger with the ledger directory containing meta.json.
npx -y @glink25/cent-cli list --dir ./my-ledger
```

In a new Codex chat, give it your ledger directory. For example, ask “Use Cent to show last month's expenses in `./my-ledger`.” [CLI guide](./packages/cent-cli/README.md)

### 🛠️ More Features
- 📱 **PWA Support**: Install to desktop
- 📥 **Smart Import**: WeChat/Alipay bills, create custom import schemes with AI
- 🏷️ **Categories & Tags**: Custom categories, tag groups, single/multi-select, preferred currencies
- 📋 **Quick Actions**: iOS Shortcuts, clipboard entry, batch editing, natural language recognition
- 🎨 **Customization**: Dark mode, reverse income and expense colors, keyboard customization

*...and many more features waiting to be discovered ✨*

---

## 🧠 Core Principles

Cent is a "pure frontend" PWA application.  
Apart from GitHub OAuth login, Cent does not rely on any backend services.

Learn more: [Using GitHub as a Database](https://glink25.github.io/post/%E7%8E%B0%E5%9C%A8%E5%BC%80%E5%A7%8B%E5%B0%86Github%E4%BD%9C%E4%B8%BA%E6%95%B0%E6%8D%AE%E5%BA%93/)

### 🗂 Data Structure

- With GitHub/Gitee sync, each ledger (Book) corresponds to a repository.
- Data is stored in JSON format within the repository, supporting historical version rollback.
- With GitHub/Gitee sync, repository names identify individual ledgers.

### 🔁 Incremental Sync Mechanism

Cent incorporates a custom incremental synchronization strategy, only syncing the differential changes:  
- Initial Sync: Full data download.  
- Subsequent Sync: Only transfers newly added or modified parts.  
- Supports offline caching and resume capability.  

This mechanism significantly improves sync efficiency, leading to a smooth and natural collaborative experience.

### 🧩 Extensible Sync Endpoints

The web app supports GitHub, Gitee, WebDAV, and S3-compatible storage for sync. You can also create a local offline ledger.

---

## 🚀 Deployment and Usage

### Method 1: Use the Online Version Directly

1. Open [https://cent.linkai.work](https://cent.linkai.work)
2. Log in and authorize with GitHub
3. Create a new ledger (a new repository will be created automatically)
4. Start recording transactions 🎉

### Method 2: Self-Deployment

1. Fork this repository  
2. Deploy on [Cloudflare Pages](https://pages.cloudflare.com/) or any static hosting platform  
3. Manually input your GitHub Token on the login screen to use it  
4. All ledgers and data are stored in your GitHub repositories  

> For security reasons, the self-hosted method cannot support GitHub/Gitee one-click-authentication. You will need to manually generate a token with read and write permissions for the repository (Repo) on the Github/Gitee settings page, and use it through the manual token input feature.
Cent uses Cloudflare Workers to deploy an online authentication service, which only provides services for trusted domains. If you require a quick login service, you can refer to the project [cent-github-backend](https://github.com/glink25/cent-github-backend) to create your own backend service and apply for an OAuth app on the corresponding platform yourself.

---

## 🧪 Development Plan

### Completed
- ✅ Incremental sync core implementation  
- ✅ Multi-user collaborative ledgers  
- ✅ AI assistant features
- ✅ Voice recording
- ✅ Multi-currency support and exchange rate management
- ✅ Map visualization of expenditures (AMap and Google Maps on the web)
- ✅ Scheduled billing
- ✅ Smart import (Alipay/WeChat bills)
- ✅ Tag system upgrade
- ✅ WebDAV and S3-compatible storage sync
- ✅ Shortcuts integration
- ✅ Batch editing

### In Progress
- 🚧 Automated testing system 
- 🚧 More sync endpoints (Dropbox / OneDrive)

### Planned
- 📋 Data report export (PDF/Excel)
- 📋 More intelligent features  

---

## 💬 Contribution and Feedback

Cent welcomes all developers and users to contribute. Please refer to the [Contribution Guide (Chinese)](docs/contributing/zh.md) before submitting code:

> QQ Group: 861180883

```bash
# Clone the project
git clone https://github.com/glink25/Cent.git

# Install dependencies
pnpm install

# Run locally
pnpm dev

# Lint
pnpm lint
```

## 📜 License

This project is licensed under the Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International (CC BY-NC-SA 4.0) License.
- You are free to share, adapt, and redistribute.
- You must give appropriate credit.
- You may not use the material for commercial purposes.
- If you remix, transform, or build upon the material, you must distribute your contributions under the same license as the original.

---

## ☕️ Buy Me a Coffee

Thank you for your support! Cent is currently maintained by a single developer, and your donations will be used for maintenance and continuous development.

---

<details>
<summary>Click to view</summary>

### 💰 Alipay

<img src="https://glink25.github.io/post-assets/sponsor-solana.jpg" width="50%" alt="Alipay QR Code">

---

### 🌐 Solana (SOL)

**Wallet Address:**

`vEzM9jmxChx2AoMMDpHARHZcUjmUCHdBShwF9eJYGEg`

**QR Code:**

<img src="https://glink25.github.io/post-assets/sponsor-alipay.jpg" width="50%" alt="solana">

---
</details>

## Testing and deployment

Run `pnpm test:core` and any affected suites during development. Use `pnpm test:all` for full regression testing. See [AGENTS.md](AGENTS.md).

Run `pnpm build` locally. Merge changes into `pre`, run `git push origin pre`, and verify them in the preview environment. After testing, merge the same changes into `main`, run `git push origin main`, and check the production site.
