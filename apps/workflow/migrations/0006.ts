export default {
  "version": 1,
  "id": "0006",
  "operations": [
    {
      "type": "createTable",
      "table": {
        "name": "requests",
        "columns": [
          "id",
          "formId",
          "applicantId",
          "createdBy",
          "proxyCreatorId",
          "createdAt",
          "payload01",
          "payload02",
          "payload03",
          "payload04",
          "payload05",
          "payload06",
          "payload07",
          "payload08",
          "payload09",
          "payload10",
          "payload11",
          "payload12",
          "payload13",
          "payload14",
          "payload15",
          "payload16",
          "payload17",
          "payload18",
          "payload19",
          "payload20",
          "payload21",
          "payload22",
          "payload23",
          "payload24"
        ],
        "primaryKey": "id"
      }
    }
  ],
  "schema": [
    {
      "name": "account",
      "columns": [
        "id",
        "userId",
        "provider",
        "providerAccountId",
        "passwordHash"
      ],
      "primaryKey": "id"
    },
    {
      "name": "approvalRoutes",
      "columns": [
        "formId",
        "revision",
        "status",
        "draft",
        "published"
      ],
      "primaryKey": "formId"
    },
    {
      "name": "authorizationPermission",
      "columns": [
        "id",
        "userId",
        "permission",
        "effect"
      ],
      "primaryKey": "id"
    },
    {
      "name": "authorizationRole",
      "columns": [
        "id",
        "userId",
        "role"
      ],
      "primaryKey": "id"
    },
    {
      "name": "employees",
      "columns": [
        "userId",
        "employeeNumber",
        "name",
        "email",
        "organizationId",
        "officeId",
        "positionId",
        "status"
      ],
      "primaryKey": "userId"
    },
    {
      "name": "offices",
      "columns": [
        "id",
        "name",
        "status"
      ],
      "primaryKey": "id"
    },
    {
      "name": "organizations",
      "columns": [
        "id",
        "name",
        "type",
        "parentId",
        "managerUserId",
        "status"
      ],
      "primaryKey": "id"
    },
    {
      "name": "passwordReset",
      "columns": [
        "id",
        "accountId",
        "tokenHash",
        "expiresAt",
        "enabled"
      ],
      "primaryKey": "id"
    },
    {
      "name": "positions",
      "columns": [
        "id",
        "name",
        "isPresident",
        "status"
      ],
      "primaryKey": "id"
    },
    {
      "name": "requestForms",
      "columns": [
        "id",
        "revision",
        "status",
        "draft",
        "published"
      ],
      "primaryKey": "id"
    },
    {
      "name": "requests",
      "columns": [
        "id",
        "formId",
        "applicantId",
        "createdBy",
        "proxyCreatorId",
        "createdAt",
        "payload01",
        "payload02",
        "payload03",
        "payload04",
        "payload05",
        "payload06",
        "payload07",
        "payload08",
        "payload09",
        "payload10",
        "payload11",
        "payload12",
        "payload13",
        "payload14",
        "payload15",
        "payload16",
        "payload17",
        "payload18",
        "payload19",
        "payload20",
        "payload21",
        "payload22",
        "payload23",
        "payload24"
      ],
      "primaryKey": "id"
    },
    {
      "name": "user",
      "columns": [
        "id",
        "name"
      ],
      "primaryKey": "id"
    }
  ]
};
