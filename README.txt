PriceLog Ver.1.00 Rev.22 正式版 移行用ZIP
============================================

【内容】
- https://tsukasalab.github.io/PriceLog/ でVer.1.00を表示
- 画面内のVer.0.93への切替ボタンを削除
- 画面内のバージョンを「Ver.1.00 Rev.22」と表示
- PWAのmanifest、service worker、キャッシュを正式URLに変更
- https://tsukasalab.github.io/PriceLog/v100/ は正式URLに誘導

【GitHubへのアップロード】
このZIPを展開して、TsukasaLab/PriceLog リポジトリのルートへ
ファイルとv100フォルダをアップロード（同名ファイルは上書き）。
*** v100フォルダ以外のファイルを、v100フォルダへアップしないでください。 ***

【アップロード前の注意】
- Ver.0.93を使用中の端末があれば、旧版のデータを先にJSONエクスポートしてください。
  公開URLを切り替えた後は、同じURLから旧画面を開けなくなります。
- Ver.1.00のローカル保存キーとSupabaseテーブルは一切変更していません。
  今まで使っていたVer.1.00の保存内容は同じブラウザでそのまま参照されます。
- Ver.0.93のデータと家族グループはVer.1.00へ自動移行されません。
  旧バックアップのインポート／新グループへの参加が必要です。
- Ver.1.00を旧URLでホーム画面に追加済みの場合、新URLから登録し直すと確実です。
- Google認証のリダイレクトURLに /PriceLog/ が許可されている必要があります。
  以前の設定画面でこのURLの登録が確認されています。
- 既存のVer.0.93用 root app.js 等は上書き・削除していません。
  使用されなくなるだけで、GitHub履歴からいつでも復元できます。
- Supabaseの既存データとSQLは一切変更しません。

【今回の構成（リポジトリルートへ配置）】
index.html, v100.js, v100.css, cloud-v100.js, sw.js,
manifest.webmanifest, guide.html, icon-pricelog-v093.png, icon-512.png,
v100/index.html（旧ブックマークからの転送ページ）

【リビジョン更新規約】
次の修正は Ver.1.00 Rev.23 とし、同時に
- index.htmlの表示と ?v=1.00.23
- sw.jsのVERSION
- 必要ならguide.html
を更新して古いPWAキャッシュを確実に更新します。
