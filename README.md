# ドスパラ店舗デザイナー

候補物件の建物の外形（Googleマップの座標）に合わせて、既存のドスパラ店舗をお手本にした外観3Dを建てるWebツールです。

**公開URL：** https://knoro-hue.github.io/dospara-store-designer/

## しくみ
| 置き場所 | 中身 | 公開範囲 |
|---|---|---|
| このリポジトリ（GitHub Pages） | ツール本体・初期のお手本 | 公開（物件データは入れない） |
| 物件データ用リポジトリ（例：`dospara-store-designer-data`） | `projects/*.json`（物件）、`projects/*.png`（サムネイル）、`data/templates.json`（共有のお手本） | **非公開（Private）** |

ブラウザから GitHub API で物件データ用リポジトリを直接読み書きします。サーバーは不要です。保存のたびにコミットが残るので、誰がいつ何を変えたかを GitHub の履歴で確認・復元できます。

## はじめに（管理者・1回だけ）
1. このリポジトリの **Settings → Pages → Build and deployment → Source** を **GitHub Actions** にする（main に push すると自動で公開されます）
2. 物件データ用に **非公開** リポジトリを作る（例：`dospara-store-designer-data`）。使う人を **Settings → Collaborators** で招待する

## 使う人の初回設定
1. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token
   - Repository access：**Only select repositories** → 物件データ用リポジトリ
   - Permissions：**Contents → Read and write**
2. ツールの「接続設定」にオーナー名・リポジトリ名・トークン・表示名を入れて「接続」
   - トークンはそのPCのブラウザ内だけに保存され、GitHub 以外には送りません

## 使い方
1. 「物件」に建物の角の座標を1行1点で貼り付け（Googleマップで右クリック→座標をコピー）。GeoJSON / KML も可。座標がなければ「幅×奥行」
2. 階数・階高・ドスパラ使用階・正面（道路側）の辺を選ぶ
3. 「お手本の店舗」で、要素ごと（ロゴ看板・屋上看板・庇・ガラス面・ポール看板など13要素）にどの店舗のデザインを使うか選ぶ
4. 「共有に保存」（Ctrl+S）。「物件一覧」から全員の物件をサムネイル付きで開けます。「共有リンクをコピー」で特定の物件を直接開くURLを渡せます
5. 「上申用4方向シート」で画像出力。夜景モード、3Dデータ（GLB）出力もあり

- 同じ物件を2人が同時に保存した場合は、後から保存した人に確認が出ます（上書き／中止）
- お手本を直したら「お手本を共有に保存」で全員に反映されます

## お手本について
`data/templates.json` の初期お手本は実店舗写真3枚（角地・屋上看板型／郡山安積店型／ロードサイド上部青帯型）から作成しました。寸法は写真からの目測です。「都市型ビル」は写真がないため仮です。

## 開発
```bash
npm install
npm run build   # → dist/index.html（three.js 同梱の1ファイル。NASに置いても動きます）
```
構成：`src/geo.js`（座標の読取り・メートル変換）、`src/builder.js`（3D組立て）、`src/github.js`（GitHub API）、`src/main.js`（画面・入出力）
