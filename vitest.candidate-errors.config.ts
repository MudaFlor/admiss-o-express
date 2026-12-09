// Keep pure error tests independent of the application RPC and Worker transforms.
export default {
  test: { environment: "node", include: ["src/lib/errors.test.ts"] },
};