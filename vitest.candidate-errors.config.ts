// Keep pure error tests independent of the application RPC and Worker transforms.
export default {
  resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
  test: { environment: "node", include: ["src/lib/errors.test.ts", "src/lib/validation/candidate-cpf-month.test.ts", "src/test/legacy-import.test.ts"] },
};