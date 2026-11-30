export default {
  "version": 1,
  "id": "0001",
  "operations": [
    {
      "type": "createTable",
      "table": {
        "name": "account",
        "columns": [
          "id",
          "userId",
          "provider",
          "providerAccountId",
          "passwordHash"
        ],
        "primaryKey": "id"
      }
    },
    {
      "type": "createTable",
      "table": {
        "name": "authorizationPermission",
        "columns": [
          "id",
          "userId",
          "permission",
          "effect"
        ],
        "primaryKey": "id"
      }
    },
    {
      "type": "createTable",
      "table": {
        "name": "authorizationRole",
        "columns": [
          "id",
          "userId",
          "role"
        ],
        "primaryKey": "id"
      }
    },
    {
      "type": "createTable",
      "table": {
        "name": "offices",
        "columns": [
          "id",
          "name",
          "status"
        ],
        "primaryKey": "id"
      }
    },
    {
      "type": "createTable",
      "table": {
        "name": "passwordReset",
        "columns": [
          "id",
          "accountId",
          "tokenHash",
          "expiresAt",
          "enabled"
        ],
        "primaryKey": "id"
      }
    },
    {
      "type": "createTable",
      "table": {
        "name": "user",
        "columns": [
          "id",
          "name"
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
      "name": "offices",
      "columns": [
        "id",
        "name",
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
      "name": "user",
      "columns": [
        "id",
        "name"
      ],
      "primaryKey": "id"
    }
  ]
};
