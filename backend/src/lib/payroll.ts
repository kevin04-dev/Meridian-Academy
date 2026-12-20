import { prisma } from "../config/prisma.js";
import { round2 } from "./http.js";

/**
 * Kenyan statutory payroll calculation.
 *
 * Rates and bands come from SchoolSettings, which an administrator maintains —
 * nothing is hardcoded, so a change in law is a settings change, not a code
 * change. The defaults below are only used to seed a fresh install.
 */

export interface PayeBand {
  /** Annual taxable income up to this threshold (inclusive). */
  upTo: number;
  /** Rate applied to income falling inside this band. */
  rate: number;
}

export interface PayrollRules {
  payeBands: PayeBand[];
  personalRelief: number;
  nssfRate: number;
  nssfCeiling: number;
  shifRate: number;
  housingLevyRate: number;
}

/** Seed values for a new install; administrators can edit them in Settings. */
export const DEFAULT_PAYROLL_RULES: PayrollRules = {
  payeBands: [
    { upTo: 288000, rate: 0.1 },
    { upTo: 388000, rate: 0.25 },
    { upTo: 6_000_000, rate: 0.3 },
    { upTo: 9_600_000, rate: 0.325 },
    { upTo: Number.MAX_SAFE_INTEGER, rate: 0.35 },
  ],
  personalRelief: 28800,
  nssfRate: 0.06,
  nssfCeiling: 86400,
  shifRate: 0.0275,
  housingLevyRate: 0.015,
};

export async function loadPayrollRules(): Promise<PayrollRules> {
  const s = await prisma.schoolSettings.findUnique({
    where: { id: "singleton" },
  });
  const stored = (s?.payrollPayeBands as unknown as PayeBand[]) ?? [];
  return {
    payeBands:
      Array.isArray(stored) && stored.length
        ? stored
        : DEFAULT_PAYROLL_RULES.payeBands,
    personalRelief: s?.payrollPersonalRelief
      ? s.payrollPersonalRelief * 12
      : DEFAULT_PAYROLL_RULES.personalRelief,
    nssfRate: s?.payrollNssfRate ?? DEFAULT_PAYROLL_RULES.nssfRate,
    nssfCeiling: s?.payrollNssfCeiling ?? DEFAULT_PAYROLL_RULES.nssfCeiling,
    shifRate: s?.payrollShifRate ?? DEFAULT_PAYROLL_RULES.shifRate,
    housingLevyRate:
      s?.payrollHousingLevyRate ?? DEFAULT_PAYROLL_RULES.housingLevyRate,
  };
}

export interface PayslipCalculation {
  grossPay: number;
  taxableIncome: number;
  grossTax: number;
  paye: number;
  nssf: number;
  shif: number;
  housingLevy: number;
  otherDeductions: number;
  totalDeductions: number;
  netPay: number;
  breakdown: {
    gross: number;
    taxable: number;
    bands: { band: string; rate: number; taxable: number; tax: number }[];
    relief: number;
    deductions: { name: string; amount: number }[];
  };
}

/**
 * Computes one payslip from a monthly salary structure.
 * PAYE is progressive across annual bands, prorated back to the month.
 */
export function calculatePayslip(
  input: {
    basicSalary: number;
    allowances: number;
    otherDeductions?: number;
  },
  rules: PayrollRules,
): PayslipCalculation {
  const gross = round2(input.basicSalary + input.allowances);

  // NSSF and SHIF are deducted from gross; they also reduce taxable income in
  // the Kenyan system via allowable deductions. We apply them as reliefs.
  const nssf = round2(Math.min(gross, rules.nssfCeiling) * rules.nssfRate);
  const shif = round2(gross * rules.shifRate);
  const housingLevy = round2(gross * rules.housingLevyRate);

  const annualGross = gross * 12;
  const annualTaxable = Math.max(0, annualGross - nssf * 12);
  const annualRelief = Math.max(rules.personalRelief - nssf * 12, 0);

  let remaining = annualTaxable;
  let previous = 0;
  let annualTax = 0;
  const bandDetail: PayslipCalculation["breakdown"]["bands"] = [];

  for (const band of rules.payeBands) {
    if (remaining <= 0) break;
    const width = Math.max(0, Math.min(band.upTo, annualTaxable) - previous);
    if (width <= 0) {
      previous = band.upTo;
      continue;
    }
    const tax = width * band.rate;
    annualTax += tax;
    bandDetail.push({
      band: `up to ${band.upTo === Number.MAX_SAFE_INTEGER ? "∞" : band.upTo.toLocaleString("en-KE")}`,
      rate: band.rate,
      taxable: round2(width),
      tax: round2(tax),
    });
    remaining -= width;
    previous = band.upTo;
  }

  const grossTax = round2(annualTax);
  const monthlyTax = Math.max(0, round2(grossTax - annualRelief) / 12);
  const paye = Math.max(0, round2(monthlyTax));

  const other = round2(input.otherDeductions ?? 0);
  const totalDeductions = round2(paye + nssf + shif + housingLevy + other);

  return {
    grossPay: gross,
    taxableIncome: round2(annualTaxable / 12),
    grossTax,
    paye,
    nssf,
    shif,
    housingLevy,
    otherDeductions: other,
    totalDeductions,
    netPay: round2(gross - totalDeductions),
    breakdown: {
      gross,
      taxable: round2(annualTaxable / 12),
      bands: bandDetail,
      relief: round2(annualRelief / 12),
      deductions: [
        { name: "PAYE", amount: paye },
        { name: "NSSF", amount: nssf },
        { name: "SHIF", amount: shif },
        { name: "Housing levy", amount: housingLevy },
        ...(other > 0 ? [{ name: "Other", amount: other }] : []),
      ],
    },
  };
}
