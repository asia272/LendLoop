// Tells Convex to trust JWTs issued by Clerk.
// Set CLERK_JWT_ISSUER_DOMAIN in the Convex dashboard (Settings -> Environment Variables).
// In Clerk: create a JWT template named "convex" (see README).
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
