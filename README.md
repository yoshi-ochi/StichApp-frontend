# StichApp Frontend

セルフホスト型 刺繍データ作成ソフト **StichApp** の UI です（公開リポジトリ）。

- React 19 + Vite + TypeScript
- Tailwind CSS v4
- Fabric.js v7（下絵レイヤー・ベクター描画・ステッチプレビュー）

ステッチ演算・PES エンコードは別リポジトリ（非公開）の FastAPI バックエンドが担当します。
このリポジトリにはバックエンドの実装・API キー等の秘密情報を含めないでください。

## セットアップ

```bash
npm install
cp .env.example .env   # 必要なら VITE_API_BASE_URL を設定
npm run dev            # http://localhost:5173
```

`VITE_API_BASE_URL` が空の場合、開発サーバーは `/api` を `http://localhost:8000` にプロキシします。

## 構成

| パス | 役割 |
| --- | --- |
| `src/components/EmbroideryCanvas.tsx` | Fabric.js キャンバス（下絵・図形描画・ステッチ表示） |
| `src/types/embroidery.ts` | バックエンドと共有する API 型（座標単位は mm） |
| `src/api/client.ts` | API クライアント |
| `src/App.tsx` | 画面レイアウト・ステッチ属性パネル |
