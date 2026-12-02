import fs from 'node:fs';
import path from 'node:path';
import XLSX from 'xlsx';

const WORKSPACE_ROOT = process.cwd();
const ENV_PATH = path.join(WORKSPACE_ROOT, '.env.local');
const EXCEL_PATH = path.join(WORKSPACE_ROOT, 'CLC emp list - (30-11-26).xlsx');
const MASTER_TABLE = 'CLC_Employee_Master';

function loadEnvLocal(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`.env.local not found at ${filePath}`);
  }
  const env = {};
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    env[key] = val;
  }
  return env;
}

function cleanText(raw) {
  const val = String(raw ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return val || null;
}

function cleanIdNumber(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return Math.trunc(raw).toString();
  }
  const val = String(raw).replace(/\s+/g, '').trim();
  return val || null;
}

function normalizeGender(raw) {
  const val = String(raw ?? '').trim().toLowerCase();
  return val.startsWith('f') ? 'Female' : 'Male';
}

function normalizeDesignation(raw) {
  const val = String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (val.includes('driver')) return 'Driver';
  if (val.includes('supervisor')) return 'Supervisor';
  return 'Sanitary Worker';
}

function normalizeDob(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    // Handle Excel serial date numbers (> 10000) vs accidental numeric ddmm.yyyy
    if (raw > 10000) {
      const parsed = XLSX.SSF.parse_date_code(raw);
      if (parsed && parsed.y && parsed.m && parsed.d) {
        return `${String(parsed.d).padStart(2, '0')}.${String(parsed.m).padStart(2, '0')}.${String(parsed.y).padStart(4, '0')}`;
      }
    }
    return String(raw).trim();
  }
  return cleanText(raw);
}

function sqlLiteral(val) {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? String(val) : 'NULL';
  }
  return `N'${String(val).replace(/'/g, "''")}'`;
}

async function runQuery(baseUrl, apiKey, sql) {
  const res = await fetch(`${baseUrl}/query`, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ sql }),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${JSON.stringify(parsed)}`);
  }
  return parsed;
}

function parseMasterRows(excelPath) {
  if (!fs.existsSync(excelPath)) {
    throw new Error(`Excel file not found at ${excelPath}`);
  }
  const wb = XLSX.readFile(excelPath, { sheetRows: 500 });
  const sheet = wb.Sheets['Sheet1'];
  if (!sheet) {
    throw new Error('Sheet1 not found in Excel workbook');
  }
  const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  const rows = [];

  for (const r of rawRows) {
    const empIdRaw = cleanText(r['Emp Id']);
    const empName = cleanText(r['Name']);
    if (!empIdRaw || !empName) continue;

    const empIdNumeric = Number(empIdRaw);
    if (!Number.isInteger(empIdNumeric) || empIdNumeric <= 0) {
      throw new Error(`Invalid Emp Id "${empIdRaw}" for ${empName}`);
    }

    const rawDesig = cleanText(r['Designation']);
    const ageNum = Number(r['Age']);

    rows.push({
      SNo: Number.isFinite(Number(r['S No'])) && r['S No'] !== '' ? Math.trunc(Number(r['S No'])) : null,
      EmpId: empIdRaw,
      EmpIdNumeric: empIdNumeric,
      EmployeeName: empName,
      FatherOrHusbandName: cleanText(r['Fathers Name / Husband Name']),
      Gender: normalizeGender(r['Gender']),
      Designation: normalizeDesignation(rawDesig),
      RawDesignation: rawDesig,
      Age: Number.isFinite(ageNum) && ageNum > 0 ? Math.trunc(ageNum) : null,
      DOB: normalizeDob(r['DOB']),
      Address: cleanText(r['Address']),
      Phone: cleanIdNumber(r['Phone']),
      AadharNo: cleanIdNumber(r['AADHAR No']),
      BankAccountNo: cleanIdNumber(r['Bank Account No']),
      IFSCCode: cleanText(r['IFSC Code']),
      PANNo: cleanText(r['PAN No']),
      EPFNo: cleanIdNumber(r['EPF No']),
      ESINo: cleanIdNumber(r['ESI No']),
      SmartCardNo: cleanIdNumber(r['Smart card No']),
    });
  }

  return rows;
}

async function main() {
  const env = loadEnvLocal(ENV_PATH);
  const baseUrl = (env.VITE_BIOMETRIC_API_URL || '').replace(/\/+$/, '');
  const apiKey = (env.VITE_BIOMETRIC_API_KEY || '').trim();
  if (!baseUrl || !apiKey) {
    throw new Error('VITE_BIOMETRIC_API_URL and VITE_BIOMETRIC_API_KEY must be set in .env.local');
  }

  const rows = parseMasterRows(EXCEL_PATH);
  console.log(`Parsed ${rows.length} employee rows from ${path.basename(EXCEL_PATH)}`);

  // 1. Create master table if it does not exist
  const createSql = `
IF OBJECT_ID(N'dbo.${MASTER_TABLE}', N'U') IS NULL
BEGIN
  CREATE TABLE dbo.${MASTER_TABLE} (
    EmpId NVARCHAR(20) NOT NULL PRIMARY KEY,
    EmpIdNumeric INT NOT NULL,
    SNo INT NULL,
    EmployeeName NVARCHAR(200) NOT NULL,
    FatherOrHusbandName NVARCHAR(200) NULL,
    Gender NVARCHAR(20) NOT NULL,
    Designation NVARCHAR(100) NOT NULL,
    RawDesignation NVARCHAR(100) NULL,
    Age INT NULL,
    DOB NVARCHAR(30) NULL,
    Address NVARCHAR(500) NULL,
    Phone NVARCHAR(30) NULL,
    AadharNo NVARCHAR(30) NULL,
    BankAccountNo NVARCHAR(50) NULL,
    IFSCCode NVARCHAR(30) NULL,
    PANNo NVARCHAR(30) NULL,
    EPFNo NVARCHAR(50) NULL,
    ESINo NVARCHAR(50) NULL,
    SmartCardNo NVARCHAR(50) NULL,
    UpdatedAt DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()
  );
  CREATE INDEX IX_${MASTER_TABLE}_EmpIdNumeric ON dbo.${MASTER_TABLE} (EmpIdNumeric);
END;
`;
  await runQuery(baseUrl, apiKey, createSql);
  console.log(`Ensured table dbo.${MASTER_TABLE} exists.`);

  // 2. Replace contents atomically in batches
  await runQuery(baseUrl, apiKey, `DELETE FROM dbo.${MASTER_TABLE};`);

  const batchSize = 50;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const valuesSql = batch
      .map(
        (r) => `(
  ${sqlLiteral(r.EmpId)},
  ${sqlLiteral(r.EmpIdNumeric)},
  ${sqlLiteral(r.SNo)},
  ${sqlLiteral(r.EmployeeName)},
  ${sqlLiteral(r.FatherOrHusbandName)},
  ${sqlLiteral(r.Gender)},
  ${sqlLiteral(r.Designation)},
  ${sqlLiteral(r.RawDesignation)},
  ${sqlLiteral(r.Age)},
  ${sqlLiteral(r.DOB)},
  ${sqlLiteral(r.Address)},
  ${sqlLiteral(r.Phone)},
  ${sqlLiteral(r.AadharNo)},
  ${sqlLiteral(r.BankAccountNo)},
  ${sqlLiteral(r.IFSCCode)},
  ${sqlLiteral(r.PANNo)},
  ${sqlLiteral(r.EPFNo)},
  ${sqlLiteral(r.ESINo)},
  ${sqlLiteral(r.SmartCardNo)}
)`
      )
      .join(',\n');

    const insertSql = `
INSERT INTO dbo.${MASTER_TABLE} (
  EmpId, EmpIdNumeric, SNo, EmployeeName, FatherOrHusbandName,
  Gender, Designation, RawDesignation, Age, DOB,
  Address, Phone, AadharNo, BankAccountNo, IFSCCode,
  PANNo, EPFNo, ESINo, SmartCardNo
)
VALUES
${valuesSql};
`;
    await runQuery(baseUrl, apiKey, insertSql);
    console.log(`Inserted rows ${i + 1}..${i + batch.length}`);
  }

  // 3. Map EmpId -> Designation onto dbo.Employees
  const mapSql = `
UPDATE e
SET e.Designation = m.Designation
FROM dbo.Employees e
INNER JOIN dbo.${MASTER_TABLE} m
  ON (
    TRY_CAST(LTRIM(RTRIM(e.EmployeeCodeInDevice)) AS INT) = m.EmpIdNumeric
    OR TRY_CAST(LTRIM(RTRIM(e.EmployeeCode)) AS INT) = m.EmpIdNumeric
  )
WHERE ISNULL(e.EmployeeCode, '') NOT LIKE 'del_%';

SELECT @@ROWCOUNT AS mapped_employees;
`;
  const mapResult = await runQuery(baseUrl, apiKey, mapSql);
  console.log('Mapped Employees result:', mapResult);

  // 4. Verify counts
  const verifyMaster = await runQuery(
    baseUrl,
    apiKey,
    `SELECT Designation, COUNT(*) AS cnt FROM dbo.${MASTER_TABLE} GROUP BY Designation ORDER BY cnt DESC;`
  );
  const verifyEmployees = await runQuery(
    baseUrl,
    apiKey,
    `SELECT Designation, COUNT(*) AS cnt FROM dbo.Employees GROUP BY Designation ORDER BY cnt DESC;`
  );
  console.log('Master table summary:', verifyMaster.rows);
  console.log('Employees table Designation summary:', verifyEmployees.rows);
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
