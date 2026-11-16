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
| `src/components/EmbroideryCanvas.tsx` | Fabric.js キャンバス（下絵・描画ツール・ステッチ表示） |
| `src/canvas/pathModel.ts` | ベジェパスの共通モデル、基本図形生成、折れ線化 |
| `src/canvas/shapes.ts` | PathModel ⇔ Fabric.js オブジェクト変換 |
| `src/canvas/nodeEditor.ts` | アンカー・ハンドルの編集 |
| `src/types/embroidery.ts` | バックエンドと共有する API 型（座標単位は mm） |
| `src/api/client.ts` | API クライアント |
| `src/App.tsx` | 画面レイアウト・ステッチ属性パネル・キーボード操作 |
| `src/project.ts` | プロジェクトファイル `.stich.json`（図形・フォト画像・下絵と配置）の保存・検証付き読み込み |
| `src/autosave.ts` | IndexedDB への自動保存（起動時に復元を提案） |
| `src/document.ts` | 編集中デザインのデータ（配列の並び = 縫い順）。Undo/Redo の単位 |
| `src/hooks/useHistory.ts` | Undo/Redo 履歴（数値入力の連続変更は1秒以内なら1ステップに統合） |
| `src/components/AutoPunchPanel.tsx` | オートパンチ（下絵 → 色領域の図形。下絵の配置に合わせて配置） |
| `src/components/PhotoStitchPanel.tsx` | フォトステッチ枠の作成（下絵と同じ位置。画像本体は document.ts の imageStore に保持） |
| `src/components/AnalysisPanel.tsx` | 3-2 糸量・時間・歪み予測（布の種類・速度、ヒートマップと予測外形の重ね表示、推奨補正の適用） |
| `src/components/PatchPanel.tsx` | ワッペン: 縁取りサテンの追加とカットライン (SVG / DXF) のプレビュー・書き出し |
| `src/components/ExportPanel.tsx` | PES 書き出し（ダウンロード・糸替え表・警告） |
| `src/components/Simulator.tsx` | 縫製シミュレーション（PES と同じ縫製プランを再生・色替え停止・布色・拡大） |
| `src/components/LetteringDialog.tsx` | 文字入れ（PC のフォント / フォントファイル、サイズ・文字間・行送り・揃え、縫い方、プレビュー）。開いたときに読み込む |
| `src/lettering/placement.ts` | 文字のまとまりの現在の配置（移動・拡大・回転）を最小二乗のアフィン変換で求める（打ち直し用） |
| `src/lettering/text.ts` | フォントの字形 → ベジェ図形（[fontkit](https://github.com/foliojs/fontkit) MIT、TTF/OTF/TTC/WOFF/WOFF2、カーニング、外形と穴の判定） |
| `src/components/SewingOrderPanel.tsx` | 縫い順リスト（ドラッグ/↑↓で並べ替え、非表示 = 縫わない） |

## 操作

| ツール | 操作 |
| --- | --- |
| ペン | クリックで角、ドラッグで曲線アンカー。始点クリックで領域、ダブルクリックか Enter でライン確定、Esc で取消 |
| 四角 / 円 | ドラッグ（Shift で正方形 / 正円） |
| 星 / 多角形 | 中心からドラッグ（頂点数はツールバーで指定） |
| ファイル | Ctrl+S で保存（`.stich.json` をダウンロード）、Ctrl+O で開く。編集内容は自動保存され、次回起動時に復元できる |
| 文字 | フォント (PC にインストール済みのもの: Chrome / Edge、またはフォントファイル) を選び、文字を入力して「デザインに追加」。字形は通常の図形として追加されるので、移動・ノード編集・縫い方の変更ができる。文字の図形を選んで「文字を編集…」で打ち直し（配置・回転は引き継ぐ。フォント本体は保存されないので、開き直した後は元のフォントの再読み込みが必要） |
| 共通 | Ctrl+Z で元に戻す、Ctrl+Y か Ctrl+Shift+Z でやり直し、Delete で選択中の図形を削除 |
| 選択 | 図形のダブルクリックでノード編集。アンカーをダブルクリックすると角とスムーズを切り替え、Delete で削除、Esc か空白クリックで終了 |
