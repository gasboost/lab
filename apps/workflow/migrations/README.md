# ワークフローのスキーマ移行

`apps/workflow` でコマンドを実行します。移行元の定義は `src/shared/tables.ts` です。`pnpm exec gasboost migrate generate` で差分を生成し、生成されたファイルは strict JSON の構文を保ったまま Git に保存します。

## demo 環境のデプロイ

demo の既存6テーブルは `0001` の baseline 登録済みです。`0002` は `positions` を、`0003` は `organizations` と `employees` を、`0004` は `requestForms` を、`0005` はフォームIDを主キーとする `approvalRoutes` を追加します。次の読み取りコマンドで適用済みと未適用のマイグレーションを確認できます。

```sh
pnpm exec gasboost migrate status --spreadsheet-id "$SPREADSHEET_ID"
```

デプロイ前に対象スプレッドシートをバックアップし、アプリと手動操作による書き込みを停止します。対象スプレッドシートの移行は単一の実行プロセスで行います。

CI が成功した最新の `main` を、GitHub Actions の既存の `demo` 環境へデプロイします。CD は `GCP_WORKLOAD_IDENTITY_PROVIDER` と `GCP_SERVICE_ACCOUNT` で Workload Identity Federation（WIF）による ADC を取得し、Node.js 24 で `SPREADSHEET_ID` を明示して `migrate apply` を実行します。適用成功後は Node.js 20 に切り替え、既存の clasp 認証、ソースの push、デプロイを実行します。適用に失敗した場合、以降の処理は停止します。

初回 CD では WIF 認証と `0002` の適用、`positions` シートと履歴の作成、clasp デプロイ、既存機能と役職管理の動作を確認します。WIF の実接続はこの初回 CD で検証します。失敗時はログと `migrate status` で原因と適用状態を確認してから CD を再実行します。

## demo 以外の環境での手動移行

Google Sheets API を有効にした環境で Application Default Credentials（ADC）を設定し、対象のスプレッドシート ID を `SPREADSHEET_ID` に指定します。ADC の設定方法は [ライブラリの手順](https://github.com/gasboost/dev/tree/main/packages/migration#authentication-and-environments) を参照してください。

適用前にアプリと手動操作による書き込みを停止し、対象スプレッドシートにつき1つのプロセスから実行します。既存環境では、新しいコードをデプロイする前にスキーマを移行します。

- **移行履歴がない既存の6テーブル環境**では、実際のヘッダー名と順序が [0001](./0001.ts) の `schema` と完全一致することを確認してから以下を実行します。後続のマイグレーションが未作成のテーブルを追加します。
- **移行履歴がなく `positions` がある環境**では、[0002](./0002.ts) と完全一致する場合に限り、以下の `--through 0001` を `--through 0002` に置き換えます。Bootstrap 済みの環境も、実際のヘッダーに一致する番号を指定します。
- **空のスプレッドシート**や**移行履歴がある環境**では、`baseline` を省略して `status` と `apply` を実行します。

```sh
pnpm exec gasboost migrate baseline --spreadsheet-id "$SPREADSHEET_ID" --through 0001
pnpm exec gasboost migrate status --spreadsheet-id "$SPREADSHEET_ID"
pnpm exec gasboost migrate apply --spreadsheet-id "$SPREADSHEET_ID"
pnpm exec gasboost migrate status --spreadsheet-id "$SPREADSHEET_ID"
```

`baseline` は対象のヘッダーを検証し、履歴を登録します。不一致が報告された場合はそこで止め、対象スプレッドシートと既存のヘッダーを確認してください。

## 組織管理・社員管理の利用開始

`0003` では認証 User と同じ `userId` を社員の主キーとし、組織の責任者は `managerUserId` で参照します。適用後は、Bootstrap 初期管理者でログインして既存の拠点・役職を確認し、責任者となる社員と最初の部を同時に登録できます。新規 Bootstrap では、初期管理者の認証ユーザーIDを Script Properties の `WORKFLOW_BOOTSTRAP_ADMIN_USER_ID` に記録します。初期管理者の ID を記録していない既存環境では、Bootstrap が付与した `管理者` ロールのユーザーが一意の場合にそのユーザーが引き続きアクセスできます。

Google アカウント登録後に業務データの保存が失敗した場合は、同じ Google アカウントのメールアドレスで再実行します。アプリは一致を確認した未関連付けの認証ユーザーを再利用します。社員情報で Google アカウントのメールアドレスは読み取り専用です。
