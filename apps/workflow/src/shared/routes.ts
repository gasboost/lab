export const routes = {
  home: "/",
  approvalRoutes: "/approval-routes",
  offices: "/offices",
  positions: "/positions",
  organizations: "/organizations",
  requests: "/requests",
  requestForms: "/request-forms",
  employees: "/employees",
  auth: {
    signIn: "/sign-in",
    signUp: "/sign-up",
    forgotPassword: "/forgot-password",
    resetPassword: "/reset-password",
  },
  system: {
    forbidden: "/forbidden",
    bootstrap: "/bootstrap",
    unauthorized: "/unauthorized",
  },
} as const;
