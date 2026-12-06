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

## 申請機能の利用開始

`0006` は `requests` シートを追加します。提出時のフォーム・経路・評価結果を含む申請は、1行にまとめて保存します。JSON は Unicode のコードポイント単位で分割し、24セルに保管します。1セルあたり最大48,001 UTF-16コード単位です。容量超過時は保存エラーを返します。

### 添付の保管先

Apps Script のスクリプトプロパティ `WORKFLOW_REQUEST_ATTACHMENTS_FOLDER_ID` に、添付専用の Google Drive フォルダ ID を設定します。デプロイの実行アカウントにフォルダ作成・ファイル作成・ゴミ箱への移動権限を付与し、申請者へのフォルダ共有は行いません。申請者は、申請の詳細からアプリの認可を経由して添付を取得します。デプロイ実行アカウントには Drive のアクセス承認が必要です。

### 操作権限と対象範囲

有効な社員には `社員` ロールの申請権限が適用されます。既定の対象は本人および自身が代理作成した申請です。代理申請には `requests:proxy` と代理対象範囲の両方が必要です。`管理者` と `総務担当者` には `requests:proxy` が付与されます。既存の認可テーブルで個別ユーザーへの許可・拒否を設定できます。

対象範囲を変更するには、スクリプトプロパティ `WORKFLOW_REQUEST_SCOPES` に JSON を設定します。`roles` はロール名から操作別の範囲を設定します。`permissions` は操作ごとの共通範囲を指定し、省略した操作には既定の範囲が適用されます。共通範囲と所属ロールの範囲は和集合です。既定を外す操作には `[]` を指定します。

```json
{
  "roles": {
    "総務担当者": {
      "proxy": [
        {
          "kind": "organizationTree",
          "value": "6f56814b-a463-46d2-af2a-37c7527159c3"
        }
      ],
      "list": [
        { "kind": "office", "value": "302bc7aa-0ae4-4af4-a01f-9bd27fac0c32" }
      ]
    }
  },
  "permissions": {
    "cancel": [{ "kind": "own" }]
  }
}
```

操作名は `list`、`read`、`create`、`edit`、`delete`、`submit`、`proxy`、`cancel`、`replaceApprover` です。範囲には `own`（本人）、`creator`（代理作成者）、`all`（全社員）、`employee`（社員）、`organization`（組織）、`organizationTree`（指定組織の配下）、`office`（拠点）、`position`（役職）を指定できます。社員・組織・配下組織・拠点・役職には対象の UUID を `value` に指定します。フォームの公開範囲と代理可否は申請フォーム管理で設定し、公開時に反映します。

### 承認権限と対象範囲

承認に使う権限は、承認待ち一覧の `requests:approvalList`、承認対象詳細・添付の `requests:approvalRead`、承認の `requests:approve`、否認の `requests:reject`、差し戻しの `requests:return`、承認者変更の `requests:replaceApprover` です。最初の5権限は `社員` ロールに付与され、現在本人が承認待ちの申請に適用されます。個別ユーザーへの許可・拒否は権限ごとに設定できます。

`requests:replaceApprover` は `管理者` と `総務担当者` に付与されます。対象範囲の既定値は空です。利用する環境では `WORKFLOW_REQUEST_SCOPES` の対象ロールに `replaceApprover` の範囲を設定し、対象申請を画面から開けるように既存の `list` と `read` の範囲も設定します。

### 申請データの扱い

公開済みフォームが変わった下書きは、開き直すと互換性のある入力と明細IDを引き継ぎます。保存・提出で送信した項目が現行定義に存在しない場合は入力エラーになり、下書きの開き直しが必要です。申請の保存容量に収まらない初期明細数ではフォームを公開できません。

初期承認状態は申請内の `steps` と各ステップの `approvers` に保存します。条件不成立のステップを `condition`、申請者本人を `applicant`、前段で承認済みの社員を `previouslyApproved`、OR成立により不要となる残りの承認者を `orSatisfied` と記録します。

操作履歴は申請と同じ行に保存します。既存申請では、この機能の導入後に実行した操作から履歴に記録します。容量を超える更新はエラーを返し、既存の状態と履歴を保持します。
