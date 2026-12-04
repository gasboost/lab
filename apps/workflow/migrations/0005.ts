export default {
  "version": 1,
  "id": "0005",
  "operations": [
    {
      "type": "createTable",
      "table": {
        "name": "approvalRoutes",
        "columns": [
          "formId",
          "revision",
          "status",
          "draft",
          "published"
        ],
        "primaryKey": "formId"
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
      "name": "user",
      "columns": [
        "id",
        "name"
      ],
      "primaryKey": "id"
    }
  ]
};
