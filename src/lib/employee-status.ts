export type EmployeeStatusTab = "ativos" | "inativos";

export type EmployeeWithStatus = {
  termination_date?: string | null;
};

/** A existência da data de desligamento define o grupo do colaborador. */
export function isEmployeeActive(employee: EmployeeWithStatus): boolean {
  return !employee.termination_date?.trim();
}

export function filterEmployeesByStatus<T extends EmployeeWithStatus>(
  rows: readonly T[],
  status: EmployeeStatusTab,
): T[] {
  return rows.filter((employee) =>
    status === "ativos" ? isEmployeeActive(employee) : !isEmployeeActive(employee),
  );
}
