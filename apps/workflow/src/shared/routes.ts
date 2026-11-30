export const routes = {
  home: "/",
  offices: "/offices",
  positions: "/positions",
  organizations: "/organizations",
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
