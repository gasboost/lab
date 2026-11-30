# ワークフローのスキーマ移行

`apps/workflow` でコマンドを実行します。移行元の定義は `src/shared/tables.ts` です。`pnpm exec gasboost migrate generate` で差分を生成し、生成されたファイルは strict JSON の構文を保ったまま Git に保存します。

## 役職管理を導入する環境

Google Sheets API を有効にした環境で Application Default Credentials（ADC）を設定し、対象のスプレッドシート ID を `SPREADSHEET_ID` に指定します。ADC の設定方法は [ライブラリの手順](https://github.com/gasboost/dev/tree/main/packages/migration#authentication-and-environments) を参照してください。

適用前にアプリと手動操作による書き込みを停止し、対象スプレッドシートにつき1つのプロセスから実行します。既存環境では、役職管理のコードをデプロイする前にスキーマを移行します。

- **移行履歴がない既存の6テーブル環境**では、実際のヘッダー名と順序が [0001](./0001.ts) の `schema` と完全一致することを確認してから以下を実行します。`0002` が `positions` を追加します。
- **移行履歴がなく `positions` がある環境**では、[0002](./0002.ts) と完全一致する場合に限り、以下の `--through 0001` を `--through 0002` に置き換えます。Bootstrap 済みの環境も、実際のヘッダーに一致する番号を指定します。
- **空のスプレッドシート**や**移行履歴がある環境**では、`baseline` を省略して `status` と `apply` を実行します。

```sh
pnpm exec gasboost migrate baseline --spreadsheet-id "$SPREADSHEET_ID" --through 0001
pnpm exec gasboost migrate status --spreadsheet-id "$SPREADSHEET_ID"
pnpm exec gasboost migrate apply --spreadsheet-id "$SPREADSHEET_ID"
pnpm exec gasboost migrate status --spreadsheet-id "$SPREADSHEET_ID"
```

`baseline` は対象のヘッダーを検証し、履歴を登録します。不一致が報告された場合はそこで止め、対象スプレッドシートと既存のヘッダーを確認してください。
