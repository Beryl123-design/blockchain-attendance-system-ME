"use client"

import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore"
import { getFirebaseDb } from "@/lib/firebase"
import {
  ECG_DEPARTMENTS,
  departmentsMatch,
  normalizeDepartmentName,
  supportsWorkOrders,
  type ECGDepartment,
} from "@/lib/departments"
import {
  createAuditLog,
  createUser,
  getUsers,
  type AppUser,
  type DutyTimelineEvent,
} from "@/lib/api-client"

export type StaffGender = "Female" | "Male"

export interface SeedPersonTemplate {
  department: ECGDepartment
  name: string
  gender: StaffGender
  email: string
  role: "supervisor" | "employee"
  jobTitle: string
  phoneNumber: string
  address: string
}

export interface ExecutiveSeedTemplate {
  department: string
  name: string
  gender: StaffGender
  email: string
  role: "md" | "ciso" | "director"
  jobTitle: string
  phoneNumber: string
  address: string
}

export const DEFAULT_SEED_PASSWORD = "EcgDemo@2026"

/**
 * 6-person Executive Board & Independent CISO leadership (3 Female, 3 Male):
 * - 1 Managing Director (Executive Apex)
 * - 1 Chief Information Security Officer (Independent of IT, direct to MD)
 * - 4 Directorate Heads overseeing all 15 ECG departments
 * Zero first-name or surname overlap with the 60 departmental staff (66/66 unique, 33F / 33M = 50/50).
 */
export const ECG_EXECUTIVE_SEED_ROSTER: readonly ExecutiveSeedTemplate[] = [
  {
    department: "Executive Management",
    name: "Mabel Danquah",
    gender: "Female",
    email: "mabel.danquah@ecggh-demo.com",
    role: "md",
    jobTitle: "Managing Director",
    phoneNumber: "+233 24 410 0001",
    address: "Avenor Executive Wing, Accra West",
  },
  {
    department: "Information Security (CISO Office)",
    name: "Samuel Koranteng",
    gender: "Male",
    email: "samuel.koranteng@ecggh-demo.com",
    role: "ciso",
    jobTitle: "Chief Information Security Officer (CISO)",
    phoneNumber: "+233 24 410 0002",
    address: "Avenor Security Command, Accra West",
  },
  {
    department: "Directorate of Technical & Grid Operations",
    name: "Bernard Addo",
    gender: "Male",
    email: "bernard.addo@ecggh-demo.com",
    role: "director",
    jobTitle: "Director, Technical & Grid Operations",
    phoneNumber: "+233 24 410 0003",
    address: "Avenor, Accra West",
  },
  {
    department: "Directorate of Commercial & Customer Operations",
    name: "Evelyn Essien",
    gender: "Female",
    email: "evelyn.essien@ecggh-demo.com",
    role: "director",
    jobTitle: "Director, Commercial & Customer Operations",
    phoneNumber: "+233 24 410 0004",
    address: "Avenor, Accra West",
  },
  {
    department: "Directorate of Finance & Supply Chain",
    name: "Cynthia Obeng",
    gender: "Female",
    email: "cynthia.obeng@ecggh-demo.com",
    role: "director",
    jobTitle: "Director, Finance & Supply Chain",
    phoneNumber: "+233 24 410 0005",
    address: "Avenor, Accra West",
  },
  {
    department: "Directorate of Corporate Services & Technology",
    name: "Francis Awuah",
    gender: "Male",
    email: "francis.awuah@ecggh-demo.com",
    role: "director",
    jobTitle: "Director, Corporate Services & Technology",
    phoneNumber: "+233 24 410 0006",
    address: "Avenor, Accra West",
  },
] as const

/**
 * 60-person ECG Accra West (Avenor) mock workforce across all 15 canonical departments.
 * - 15 Department Heads / Supervisors (8 Female, 7 Male)
 * - 45 Departmental Employees (22 Female, 23 Male)
 * - Combined with the 6-person Executive Board & CISO (3F, 3M) => 66 total staff (33 Female, 33 Male = exact 50/50)
 * - Zero repeated first names AND zero repeated surnames across all 66 staff
 */
export const ECG_SEED_ROSTER: readonly SeedPersonTemplate[] = [
  // 1. Engineering (2F, 2M)
  {
    department: "Engineering",
    name: "Abena Mensah",
    gender: "Female",
    email: "abena.mensah@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Principal Electrical Engineer",
    phoneNumber: "+233 24 410 1001",
    address: "Avenor, Accra West",
  },
  {
    department: "Engineering",
    name: "Kwame Boateng",
    gender: "Male",
    email: "kwame.boateng@ecggh-demo.com",
    role: "employee",
    jobTitle: "Senior Protection Engineer",
    phoneNumber: "+233 24 410 1002",
    address: "Kaneshie, Accra West",
  },
  {
    department: "Engineering",
    name: "Esi Asante",
    gender: "Female",
    email: "esi.asante@ecggh-demo.com",
    role: "employee",
    jobTitle: "Distribution Planning Engineer",
    phoneNumber: "+233 24 410 1003",
    address: "Tesano, Accra West",
  },
  {
    department: "Engineering",
    name: "Kofi Osei",
    gender: "Male",
    email: "kofi.osei@ecggh-demo.com",
    role: "employee",
    jobTitle: "Substation Design Engineer",
    phoneNumber: "+233 24 410 1004",
    address: "Achimota, Accra West",
  },

  // 2. Operations (2F, 2M)
  {
    department: "Operations",
    name: "Yaw Acheampong",
    gender: "Male",
    email: "yaw.acheampong@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Grid Operations Manager",
    phoneNumber: "+233 24 410 1005",
    address: "Avenor, Accra West",
  },
  {
    department: "Operations",
    name: "Akosua Appiah",
    gender: "Female",
    email: "akosua.appiah@ecggh-demo.com",
    role: "employee",
    jobTitle: "Network Control Officer",
    phoneNumber: "+233 24 410 1006",
    address: "Lapaz, Accra West",
  },
  {
    department: "Operations",
    name: "Nana Agyeman",
    gender: "Male",
    email: "nana.agyeman@ecggh-demo.com",
    role: "employee",
    jobTitle: "Shift Dispatch Controller",
    phoneNumber: "+233 24 410 1007",
    address: "Odorkor, Accra West",
  },
  {
    department: "Operations",
    name: "Adwoa Owusu",
    gender: "Female",
    email: "adwoa.owusu@ecggh-demo.com",
    role: "employee",
    jobTitle: "Outage Coordination Officer",
    phoneNumber: "+233 24 410 1008",
    address: "Darkuman, Accra West",
  },

  // 3. Distribution (2F, 2M)
  {
    department: "Distribution",
    name: "Ama Darko",
    gender: "Female",
    email: "ama.darko@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Distribution Operations Head",
    phoneNumber: "+233 24 410 1009",
    address: "Avenor, Accra West",
  },
  {
    department: "Distribution",
    name: "Kojo Antwi",
    gender: "Male",
    email: "kojo.antwi@ecggh-demo.com",
    role: "employee",
    jobTitle: "Senior Overhead Linesman",
    phoneNumber: "+233 24 410 1010",
    address: "Dansoman, Accra West",
  },
  {
    department: "Distribution",
    name: "Afia Bonsu",
    gender: "Female",
    email: "afia.bonsu@ecggh-demo.com",
    role: "employee",
    jobTitle: "Underground Cable Technician",
    phoneNumber: "+233 24 410 1011",
    address: "Abeka, Accra West",
  },
  {
    department: "Distribution",
    name: "Kwesi Frimpong",
    gender: "Male",
    email: "kwesi.frimpong@ecggh-demo.com",
    role: "employee",
    jobTitle: "Feeder Maintenance Technician",
    phoneNumber: "+233 24 410 1012",
    address: "Mallam, Accra West",
  },

  // 4. Technical Services (2F, 2M)
  {
    department: "Technical Services",
    name: "Emmanuel Tetteh",
    gender: "Male",
    email: "emmanuel.tetteh@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Technical Services Supervisor",
    phoneNumber: "+233 24 410 1013",
    address: "Avenor, Accra West",
  },
  {
    department: "Technical Services",
    name: "Mawusi Agbeko",
    gender: "Female",
    email: "mawusi.agbeko@ecggh-demo.com",
    role: "employee",
    jobTitle: "Transformer Testing Technician",
    phoneNumber: "+233 24 410 1014",
    address: "Korle Bu, Accra West",
  },
  {
    department: "Technical Services",
    name: "Nii Lartey",
    gender: "Male",
    email: "nii.lartey@ecggh-demo.com",
    role: "employee",
    jobTitle: "Switchgear Maintenance Specialist",
    phoneNumber: "+233 24 410 1015",
    address: "Mamprobi, Accra West",
  },
  {
    department: "Technical Services",
    name: "Efua Quaye",
    gender: "Female",
    email: "efua.quaye@ecggh-demo.com",
    role: "employee",
    jobTitle: "Protection Relay Technician",
    phoneNumber: "+233 24 410 1016",
    address: "Weija, Accra West",
  },

  // 5. Metering (2F, 2M)
  {
    department: "Metering",
    name: "Naa Lamptey",
    gender: "Female",
    email: "naa.lamptey@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Metering & Revenue Protection Head",
    phoneNumber: "+233 24 410 1017",
    address: "Avenor, Accra West",
  },
  {
    department: "Metering",
    name: "Selorm Klu",
    gender: "Male",
    email: "selorm.klu@ecggh-demo.com",
    role: "employee",
    jobTitle: "Smart Meter Commissioning Officer",
    phoneNumber: "+233 24 410 1018",
    address: "Kwashieman, Accra West",
  },
  {
    department: "Metering",
    name: "Dzigbordi Dogbe",
    gender: "Female",
    email: "dzigbordi.dogbe@ecggh-demo.com",
    role: "employee",
    jobTitle: "Meter Calibration Technician",
    phoneNumber: "+233 24 410 1019",
    address: "North Kaneshie, Accra West",
  },
  {
    department: "Metering",
    name: "Fiifi Annan",
    gender: "Male",
    email: "fiifi.annan@ecggh-demo.com",
    role: "employee",
    jobTitle: "Bulk Meter Inspector",
    phoneNumber: "+233 24 410 1020",
    address: "Kokomlemle, Accra West",
  },

  // 6. Information Technology (IT) (2F, 2M)
  {
    department: "Information Technology (IT)",
    name: "Delali Nyavor",
    gender: "Male",
    email: "delali.nyavor@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "IT Infrastructure Manager",
    phoneNumber: "+233 24 410 1021",
    address: "Avenor, Accra West",
  },
  {
    department: "Information Technology (IT)",
    name: "Kafui Adjetey",
    gender: "Female",
    email: "kafui.adjetey@ecggh-demo.com",
    role: "employee",
    jobTitle: "Network Security Analyst",
    phoneNumber: "+233 24 410 1022",
    address: "Dzorwulu, Accra",
  },
  {
    department: "Information Technology (IT)",
    name: "Ato Sackey",
    gender: "Male",
    email: "ato.sackey@ecggh-demo.com",
    role: "employee",
    jobTitle: "Enterprise Systems Engineer",
    phoneNumber: "+233 24 410 1023",
    address: "Tesano, Accra West",
  },
  {
    department: "Information Technology (IT)",
    name: "Araba Ofori",
    gender: "Female",
    email: "araba.ofori@ecggh-demo.com",
    role: "employee",
    jobTitle: "IT Service Desk Specialist",
    phoneNumber: "+233 24 410 1024",
    address: "Achimota, Accra West",
  },

  // 7. Customer Service (2F, 2M)
  {
    department: "Customer Service",
    name: "Gifty Quartey",
    gender: "Female",
    email: "gifty.quartey@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Customer Experience Lead",
    phoneNumber: "+233 24 410 1025",
    address: "Avenor, Accra West",
  },
  {
    department: "Customer Service",
    name: "Tettey Nartey",
    gender: "Male",
    email: "tettey.nartey@ecggh-demo.com",
    role: "employee",
    jobTitle: "Field Customer Liaison Officer",
    phoneNumber: "+233 24 410 1026",
    address: "Kaneshie, Accra West",
  },
  {
    department: "Customer Service",
    name: "Aba Hammond",
    gender: "Female",
    email: "aba.hammond@ecggh-demo.com",
    role: "employee",
    jobTitle: "Service Desk Representative",
    phoneNumber: "+233 24 410 1027",
    address: "Dansoman, Accra West",
  },
  {
    department: "Customer Service",
    name: "Kweku Baidoo",
    gender: "Male",
    email: "kweku.baidoo@ecggh-demo.com",
    role: "employee",
    jobTitle: "New Connections Officer",
    phoneNumber: "+233 24 410 1028",
    address: "Odorkor, Accra West",
  },

  // 8. Commercial (2F, 2M)
  {
    department: "Commercial",
    name: "Sulemana Yakubu",
    gender: "Male",
    email: "sulemana.yakubu@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Commercial Operations Manager",
    phoneNumber: "+233 24 410 1029",
    address: "Avenor, Accra West",
  },
  {
    department: "Commercial",
    name: "Amina Mahama",
    gender: "Female",
    email: "amina.mahama@ecggh-demo.com",
    role: "employee",
    jobTitle: "Key Accounts & Billing Officer",
    phoneNumber: "+233 24 410 1030",
    address: "Achimota, Accra West",
  },
  {
    department: "Commercial",
    name: "Fuseini Seidu",
    gender: "Male",
    email: "fuseini.seidu@ecggh-demo.com",
    role: "employee",
    jobTitle: "Revenue Assurance Analyst",
    phoneNumber: "+233 24 410 1031",
    address: "Abeka, Accra West",
  },
  {
    department: "Commercial",
    name: "Zainab Alhassan",
    gender: "Female",
    email: "zainab.alhassan@ecggh-demo.com",
    role: "employee",
    jobTitle: "Tariff & Energy Sales Officer",
    phoneNumber: "+233 24 410 1032",
    address: "Lapaz, Accra West",
  },

  // 9. Finance (2F, 2M)
  {
    department: "Finance",
    name: "Beatrice Kumi",
    gender: "Female",
    email: "beatrice.kumi@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Regional Finance Manager",
    phoneNumber: "+233 24 410 1033",
    address: "Avenor, Accra West",
  },
  {
    department: "Finance",
    name: "Osei-Tutu Yeboah",
    gender: "Male",
    email: "oseitutu.yeboah@ecggh-demo.com",
    role: "employee",
    jobTitle: "Payroll & Allowances Accountant",
    phoneNumber: "+233 24 410 1034",
    address: "Tesano, Accra West",
  },
  {
    department: "Finance",
    name: "Yaa Amoako",
    gender: "Female",
    email: "yaa.amoako@ecggh-demo.com",
    role: "employee",
    jobTitle: "Accounts Payable Officer",
    phoneNumber: "+233 24 410 1035",
    address: "North Kaneshie, Accra West",
  },
  {
    department: "Finance",
    name: "Gideon Amponsah",
    gender: "Male",
    email: "gideon.amponsah@ecggh-demo.com",
    role: "employee",
    jobTitle: "Budget & Treasury Analyst",
    phoneNumber: "+233 24 410 1036",
    address: "Dansoman, Accra West",
  },

  // 10. Human Resources (2F, 2M)
  {
    department: "Human Resources",
    name: "Daniel Boadu",
    gender: "Male",
    email: "daniel.boadu@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Regional HR Manager",
    phoneNumber: "+233 24 410 1037",
    address: "Avenor, Accra West",
  },
  {
    department: "Human Resources",
    name: "Akua Sarpong",
    gender: "Female",
    email: "akua.sarpong@ecggh-demo.com",
    role: "employee",
    jobTitle: "Workforce Planning Officer",
    phoneNumber: "+233 24 410 1038",
    address: "Kokomlemle, Accra West",
  },
  {
    department: "Human Resources",
    name: "Richmond Opoku",
    gender: "Male",
    email: "richmond.opoku@ecggh-demo.com",
    role: "employee",
    jobTitle: "Employee Relations Specialist",
    phoneNumber: "+233 24 410 1039",
    address: "Achimota, Accra West",
  },
  {
    department: "Human Resources",
    name: "Enyonam Gbekor",
    gender: "Female",
    email: "enyonam.gbekor@ecggh-demo.com",
    role: "employee",
    jobTitle: "Training & Development Coordinator",
    phoneNumber: "+233 24 410 1040",
    address: "Tesano, Accra West",
  },

  // 11. Procurement (2F, 2M)
  {
    department: "Procurement",
    name: "Patience Nkrumah",
    gender: "Female",
    email: "patience.nkrumah@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Procurement & Stores Lead",
    phoneNumber: "+233 24 410 1041",
    address: "Avenor, Accra West",
  },
  {
    department: "Procurement",
    name: "Baffour Gyamfi",
    gender: "Male",
    email: "baffour.gyamfi@ecggh-demo.com",
    role: "employee",
    jobTitle: "Materials & Stores Officer",
    phoneNumber: "+233 24 410 1042",
    address: "Kaneshie, Accra West",
  },
  {
    department: "Procurement",
    name: "Serwaa Adu",
    gender: "Female",
    email: "serwaa.adu@ecggh-demo.com",
    role: "employee",
    jobTitle: "Vendor Contracts Officer",
    phoneNumber: "+233 24 410 1043",
    address: "Darkuman, Accra West",
  },
  {
    department: "Procurement",
    name: "Ebo Bentil",
    gender: "Male",
    email: "ebo.bentil@ecggh-demo.com",
    role: "employee",
    jobTitle: "Logistics & Inventory Analyst",
    phoneNumber: "+233 24 410 1044",
    address: "Odorkor, Accra West",
  },

  // 12. Legal (2F, 2M)
  {
    department: "Legal",
    name: "Kwadwo Asamoah",
    gender: "Male",
    email: "kwadwo.asamoah@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Principal Legal Counsel",
    phoneNumber: "+233 24 410 1045",
    address: "Avenor, Accra West",
  },
  {
    department: "Legal",
    name: "Nana-Ama Mireku",
    gender: "Female",
    email: "nanaama.mireku@ecggh-demo.com",
    role: "employee",
    jobTitle: "Regulatory Compliance Officer",
    phoneNumber: "+233 24 410 1046",
    address: "Tesano, Accra West",
  },
  {
    department: "Legal",
    name: "Elikem Tsikata",
    gender: "Male",
    email: "elikem.tsikata@ecggh-demo.com",
    role: "employee",
    jobTitle: "Wayleave & Land Rights Officer",
    phoneNumber: "+233 24 410 1047",
    address: "Dansoman, Accra West",
  },
  {
    department: "Legal",
    name: "Maame-Esi Poku",
    gender: "Female",
    email: "maameesi.poku@ecggh-demo.com",
    role: "employee",
    jobTitle: "Contracts & Litigation Associate",
    phoneNumber: "+233 24 410 1048",
    address: "Achimota, Accra West",
  },

  // 13. Administration (2F, 2M)
  {
    department: "Administration",
    name: "Faustina Odoi",
    gender: "Female",
    email: "faustina.odoi@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Regional Administration Lead",
    phoneNumber: "+233 24 410 1049",
    address: "Avenor, Accra West",
  },
  {
    department: "Administration",
    name: "Caleb Aryee",
    gender: "Male",
    email: "caleb.aryee@ecggh-demo.com",
    role: "employee",
    jobTitle: "Fleet & Facilities Coordinator",
    phoneNumber: "+233 24 410 1050",
    address: "Korle Bu, Accra West",
  },
  {
    department: "Administration",
    name: "Dede Kotey",
    gender: "Female",
    email: "dede.kotey@ecggh-demo.com",
    role: "employee",
    jobTitle: "Records & Office Operations Officer",
    phoneNumber: "+233 24 410 1051",
    address: "Mamprobi, Accra West",
  },
  {
    department: "Administration",
    name: "Obed Tagoe",
    gender: "Male",
    email: "obed.tagoe@ecggh-demo.com",
    role: "employee",
    jobTitle: "Estates & Protocol Officer",
    phoneNumber: "+233 24 410 1052",
    address: "Kaneshie, Accra West",
  },

  // 14. Health, Safety & Environment (HSE) (2F, 2M)
  {
    department: "Health, Safety & Environment (HSE)",
    name: "Edem Kpodo",
    gender: "Male",
    email: "edem.kpodo@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Regional HSE Manager",
    phoneNumber: "+233 24 410 1053",
    address: "Avenor, Accra West",
  },
  {
    department: "Health, Safety & Environment (HSE)",
    name: "Aseye Senyo",
    gender: "Female",
    email: "aseye.senyo@ecggh-demo.com",
    role: "employee",
    jobTitle: "Field Safety Compliance Officer",
    phoneNumber: "+233 24 410 1054",
    address: "Weija, Accra West",
  },
  {
    department: "Health, Safety & Environment (HSE)",
    name: "Ibrahim Salifu",
    gender: "Male",
    email: "ibrahim.salifu@ecggh-demo.com",
    role: "employee",
    jobTitle: "Environmental & PPE Inspector",
    phoneNumber: "+233 24 410 1055",
    address: "Lapaz, Accra West",
  },
  {
    department: "Health, Safety & Environment (HSE)",
    name: "Mariama Abdulai",
    gender: "Female",
    email: "mariama.abdulai@ecggh-demo.com",
    role: "employee",
    jobTitle: "Occupational Health Nurse",
    phoneNumber: "+233 24 410 1056",
    address: "Achimota, Accra West",
  },

  // 15. Internal Audit (2F, 2M)
  {
    department: "Internal Audit",
    name: "Priscilla Kwakye",
    gender: "Female",
    email: "priscilla.kwakye@ecggh-demo.com",
    role: "supervisor",
    jobTitle: "Chief Internal Auditor",
    phoneNumber: "+233 24 410 1057",
    address: "Avenor, Accra West",
  },
  {
    department: "Internal Audit",
    name: "Sampson Dadzie",
    gender: "Male",
    email: "sampson.dadzie@ecggh-demo.com",
    role: "employee",
    jobTitle: "IT & Systems Auditor",
    phoneNumber: "+233 24 410 1058",
    address: "Tesano, Accra West",
  },
  {
    department: "Internal Audit",
    name: "Comfort Blankson",
    gender: "Female",
    email: "comfort.blankson@ecggh-demo.com",
    role: "employee",
    jobTitle: "Financial Compliance Auditor",
    phoneNumber: "+233 24 410 1059",
    address: "Dansoman, Accra West",
  },
  {
    department: "Internal Audit",
    name: "Michael Cudjoe",
    gender: "Male",
    email: "michael.cudjoe@ecggh-demo.com",
    role: "employee",
    jobTitle: "Field Operations Auditor",
    phoneNumber: "+233 24 410 1060",
    address: "Abeka, Accra West",
  },
] as const

export interface DepartmentCoverageRow {
  department: ECGDepartment
  supervisors: AppUser[]
  employees: AppUser[]
  hasSupervisor: boolean
  missingSupervisorTemplate: SeedPersonTemplate | null
  missingEmployeeTemplates: SeedPersonTemplate[]
}

export interface ExecutiveCoverageRow {
  template: ExecutiveSeedTemplate
  existingUser: AppUser | null
  covered: boolean
}

export function analyzeExecutiveCoverage(existingUsers: AppUser[]): ExecutiveCoverageRow[] {
  return ECG_EXECUTIVE_SEED_ROSTER.map((template) => {
    const matched =
      existingUsers.find((u) => {
        if (template.role === "md") return u.role === "md"
        if (template.role === "ciso") return u.role === "ciso"
        return u.role === "director" && departmentsMatch(u.department, template.department)
      }) ||
      existingUsers.find((u) => u.email.toLowerCase() === template.email.toLowerCase()) ||
      null

    return {
      template,
      existingUser: matched,
      covered: Boolean(matched),
    }
  })
}

export interface RosterGenderStats {
  total: number
  female: number
  male: number
  femaleExecutives: number
  maleExecutives: number
  femaleHeads: number
  maleHeads: number
  femaleEmployees: number
  maleEmployees: number
}

export function getSeedRosterGenderStats(): RosterGenderStats {
  let femaleExecutives = 0
  let maleExecutives = 0
  let femaleHeads = 0
  let maleHeads = 0
  let femaleEmployees = 0
  let maleEmployees = 0
  for (const e of ECG_EXECUTIVE_SEED_ROSTER) {
    if (e.gender === "Female") femaleExecutives++
    else maleExecutives++
  }
  for (const p of ECG_SEED_ROSTER) {
    if (p.role === "supervisor") {
      if (p.gender === "Female") femaleHeads++
      else maleHeads++
    } else {
      if (p.gender === "Female") femaleEmployees++
      else maleEmployees++
    }
  }
  return {
    total: ECG_EXECUTIVE_SEED_ROSTER.length + ECG_SEED_ROSTER.length,
    female: femaleExecutives + femaleHeads + femaleEmployees,
    male: maleExecutives + maleHeads + maleEmployees,
    femaleExecutives,
    maleExecutives,
    femaleHeads,
    maleHeads,
    femaleEmployees,
    maleEmployees,
  }
}

export function analyzeDepartmentCoverage(existingUsers: AppUser[]): DepartmentCoverageRow[] {
  const existingNameSet = new Set(existingUsers.map((u) => u.name.trim().toLowerCase()))
  const existingEmailSet = new Set(existingUsers.map((u) => u.email.trim().toLowerCase()))

  return ECG_DEPARTMENTS.map((dept) => {
    const deptUsers = existingUsers.filter((u) => departmentsMatch(u.department, dept))
    const supervisors = deptUsers.filter((u) =>
      dept === "Human Resources" ? u.role === "supervisor" || u.role === "hr" : u.role === "supervisor",
    )
    const employees = deptUsers.filter((u) => u.role === "employee")

    const deptTemplates = ECG_SEED_ROSTER.filter((t) => t.department === dept)
    const headTemplate = deptTemplates.find((t) => t.role === "supervisor") || null
    const empTemplates = deptTemplates.filter(
      (t) =>
        t.role === "employee" &&
        !existingNameSet.has(t.name.toLowerCase()) &&
        !existingEmailSet.has(t.email.toLowerCase()),
    )

    const hasSupervisor = supervisors.length > 0
    const missingSupervisorTemplate =
      !hasSupervisor &&
      headTemplate &&
      !existingNameSet.has(headTemplate.name.toLowerCase()) &&
      !existingEmailSet.has(headTemplate.email.toLowerCase())
        ? headTemplate
        : null

    const neededEmployees = Math.max(0, 3 - employees.length)
    const missingEmployeeTemplates = empTemplates.slice(0, neededEmployees)

    return {
      department: dept,
      supervisors,
      employees,
      hasSupervisor,
      missingSupervisorTemplate,
      missingEmployeeTemplates,
    }
  })
}

export interface SeedOptions {
  defaultPassword: string
  provisionSupervisorLogins: boolean
  provisionEmployeeLogins: boolean
  seedOperationalData: boolean
  onProgress?: (progress: SeedProgress) => void
}

export interface SeedProgress {
  stage: string
  current: number
  total: number
  detail: string
}

export interface SeededCredential {
  department: string
  name: string
  gender: StaffGender
  role: "md" | "ciso" | "director" | "supervisor" | "employee"
  jobTitle: string
  email: string
  hasAuthLogin: boolean
  status: "created" | "existing" | "profile_only"
}

export interface SeedResult {
  executivesCreated: number
  supervisorsCreated: number
  employeesCreated: number
  attendanceCreated: number
  workOrdersCreated: number
  leavesCreated: number
  issuesCreated: number
  claimsCreated: number
  safetyChecklistsCreated: number
  itRequestsCreated: number
  auditExceptionsCreated: number
  requisitionsCreated: number
  shiftRostersCreated: number
  payrollsCreated: number
  bulletinsCreated: number
  skippedExisting: number
  warnings: string[]
  credentials: SeededCredential[]
}

function slugDept(dept: string): string {
  return dept
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 24)
}

function isoDateOffset(daysDelta: number): string {
  const d = new Date()
  d.setDate(d.getDate() + daysDelta)
  return d.toISOString().split("T")[0]
}

function isoDateTime(dateStr: string, hour: number, minute: number): string {
  const h = String(hour).padStart(2, "0")
  const m = String(minute).padStart(2, "0")
  return `${dateStr}T${h}:${m}:00.000Z`
}

async function computeCanonicalHash(payload: Record<string, unknown>): Promise<string> {
  const text = JSON.stringify(payload)
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoded = new TextEncoder().encode(text)
    const digest = await crypto.subtle.digest("SHA-256", encoded)
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
    return `0x${hex}`
  }
  return `0x${Array.from(text)
    .reduce((acc, ch) => ((acc << 5) - acc + ch.charCodeAt(0)) >>> 0, 0)
    .toString(16)
    .padStart(64, "0")}`
}

async function writeIfMissing(
  collectionName: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<boolean> {
  const db = getFirebaseDb()
  const ref = doc(db, collectionName, docId)
  const snap = await getDoc(ref)
  if (snap.exists()) return false
  await setDoc(ref, {
    ...data,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  })
  return true
}

async function upsertSeedDoc(
  collectionName: string,
  docId: string,
  data: Record<string, unknown>,
): Promise<boolean> {
  const db = getFirebaseDb()
  const ref = doc(db, collectionName, docId)
  const snap = await getDoc(ref)
  await setDoc(
    ref,
    {
      ...data,
      ...(snap.exists() ? {} : { createdAt: serverTimestamp() }),
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  )
  return !snap.exists()
}

const ACCRA_WEST_SITES: Record<
  string,
  { label: string; lat: number; lng: number; endLabel: string; endLat: number; endLng: number }
> = {
  Engineering: {
    label: "Achimota Bulk Supply Point",
    lat: 5.6122,
    lng: -0.2286,
    endLabel: "Tesano 33/11kV Substation",
    endLat: 5.5964,
    endLng: -0.2298,
  },
  Operations: {
    label: "Kaneshie Primary Substation",
    lat: 5.5681,
    lng: -0.2335,
    endLabel: "North Kaneshie Ring B Switching Post",
    endLat: 5.5858,
    endLng: -0.2371,
  },
  Distribution: {
    label: "Odorkor 11kV Feeder Line",
    lat: 5.5819,
    lng: -0.2647,
    endLabel: "Kwashieman Official Town Junction",
    endLat: 5.5926,
    endLng: -0.2738,
  },
  "Technical Services": {
    label: "Dansoman Ring Main Unit 04",
    lat: 5.5416,
    lng: -0.2622,
    endLabel: "Korle Bu Teaching Hospital RMU",
    endLat: 5.5372,
    endLng: -0.2273,
  },
  Metering: {
    label: "Abeka Lapaz Commercial Cluster",
    lat: 5.6034,
    lng: -0.2498,
    endLabel: "North Industrial Area Factory Zone",
    endLat: 5.5762,
    endLng: -0.2292,
  },
  "Customer Service": {
    label: "Darkuman Service Zone B",
    lat: 5.5892,
    lng: -0.2584,
    endLabel: "Kaneshie Estate Commercial Desk",
    endLat: 5.5653,
    endLng: -0.2392,
  },
  "Health, Safety & Environment (HSE)": {
    label: "Weija Grid Corridor Audit Site",
    lat: 5.5567,
    lng: -0.3241,
    endLabel: "Mallam Junction Corridor Check",
    endLat: 5.5712,
    endLng: -0.2856,
  },
}

const AVENOR_OFFICE = { label: "ECG Accra West Regional Office (Avenor)", lat: 5.5718, lng: -0.2179 }

const WORK_ORDER_SPECS: Record<
  string,
  Array<{
    title: string
    category: string
    priority: "low" | "medium" | "high" | "critical"
    status: "assigned" | "en_route" | "in_progress" | "completed"
    location: string
    lat: number
    lng: number
    description: string
  }>
> = {
  Engineering: [
    {
      title: "11kV Feeder Protection Relay Recalibration",
      category: "Substation Maintenance",
      priority: "high",
      status: "in_progress",
      location: "Achimota Bulk Supply Point",
      lat: 5.6122,
      lng: -0.2286,
      description: "Recalibrate overcurrent and earth-fault relays on Feeder 4 following load transfer.",
    },
    {
      title: "Transformer Thermal Imaging & Oil Sampling",
      category: "Preventive Maintenance",
      priority: "medium",
      status: "assigned",
      location: "Tesano 33/11kV Substation",
      lat: 5.5964,
      lng: -0.2298,
      description: "Perform thermographic scan and collect dielectric oil sample from T2 transformer.",
    },
  ],
  Operations: [
    {
      title: "Emergency Feeder Outage Switching & Isolation",
      category: "Emergency Fault Restoration",
      priority: "critical",
      status: "en_route",
      location: "Kaneshie Market Feeder 2",
      lat: 5.5681,
      lng: -0.2335,
      description: "Isolate tripped feeder section and back-feed healthy ring customers via secondary link.",
    },
    {
      title: "Peak Load Balancing Across Avenor Ring",
      category: "Grid Switching",
      priority: "medium",
      status: "completed",
      location: "Avenor Control Desk / Ring B",
      lat: 5.5734,
      lng: -0.2206,
      description: "Rebalance evening peak demand between Avenor and North Kaneshie feeders.",
    },
  ],
  Distribution: [
    {
      title: "Replace Damaged LV Overhead Jumper & Cross-Arm",
      category: "Line Maintenance",
      priority: "high",
      status: "in_progress",
      location: "Odorkor Official Town Pole #42",
      lat: 5.5819,
      lng: -0.2647,
      description: "Replace heat-damaged aluminum jumper and corroded cross-arm bracket on LV pole.",
    },
    {
      title: "Underground Cable Fault Localization & Jointing",
      category: "Fault Restoration",
      priority: "critical",
      status: "assigned",
      location: "Dansoman Last Stop Junction",
      lat: 5.5349,
      lng: -0.2704,
      description: "Pinpoint cable insulation fault with thumper van and complete heat-shrink resin joint.",
    },
  ],
  "Technical Services": [
    {
      title: "RMU SF6 Gas Pressure Inspection & Breaker Test",
      category: "Switchgear Servicing",
      priority: "high",
      status: "assigned",
      location: "Korle Bu Teaching Hospital RMU",
      lat: 5.5372,
      lng: -0.2273,
      description: "Verify SF6 pressure gauge levels and test trip coil operation on critical hospital supply.",
    },
    {
      title: "Distribution Transformer Tap Changer Servicing",
      category: "Transformer Maintenance",
      priority: "medium",
      status: "completed",
      location: "Mallam Junction Substation",
      lat: 5.5712,
      lng: -0.2856,
      description: "Step down tap position to stabilize residential voltage profile within +/-5% limit.",
    },
  ],
  Metering: [
    {
      title: "Bulk Smart Meter CT Ratio Verification",
      category: "Revenue Protection",
      priority: "high",
      status: "in_progress",
      location: "North Industrial Area Factory #14",
      lat: 5.5762,
      lng: -0.2292,
      description: "Inspect CT wiring polarity, seal integrity, and remote AMR telemetry synchronization.",
    },
    {
      title: "Three-Phase Prepaid Meter Replacement",
      category: "Meter Installation",
      priority: "medium",
      status: "assigned",
      location: "Abeka Lapaz Plaza Block C",
      lat: 5.6034,
      lng: -0.2498,
      description: "Replace faulty LCD keypad meter and migrate remaining customer credit balance.",
    },
  ],
  "Customer Service": [
    {
      title: "New Commercial Service Connection Verification",
      category: "New Connection",
      priority: "medium",
      status: "en_route",
      location: "Darkuman Nyamekye High Street",
      lat: 5.5892,
      lng: -0.2584,
      description: "Verify pole-to-premise service drop readiness and confirm meter box installation.",
    },
    {
      title: "High-Bill Complaint & On-Site Meter Reading Audit",
      category: "Customer Resolution",
      priority: "low",
      status: "completed",
      location: "Kaneshie Estate House 28",
      lat: 5.5653,
      lng: -0.2392,
      description: "Inspect customer installation for earth leakage and confirm historical meter readings.",
    },
  ],
}

export interface LiveGpsSyncResult {
  attendanceSynced: number
  workOrdersSynced: number
  fieldRoutesSynced: number
}

/**
 * Publishes / refreshes live today & yesterday GPS attendance shifts, multi-stop field routes,
 * and distinct Accra West work order pins directly in Firestore for immediate OpenStreetMap viewing.
 */
export async function syncLiveOperationalGpsData(
  adminProfile: AppUser,
  onProgress?: (progress: SeedProgress) => void,
): Promise<LiveGpsSyncResult> {
  const report = (stage: string, current: number, total: number, detail: string) => {
    onProgress?.({ stage, current, total, detail })
  }

  report("Loading live Accra West workforce", 1, 4, "Resolving department staff and supervisors...")
  const allUsers = await getUsers(adminProfile)
  const employeesByDept = new Map<ECGDepartment, AppUser[]>()
  const supervisorByDept = new Map<ECGDepartment, AppUser>()

  for (const dept of ECG_DEPARTMENTS) {
    const deptEmps = allUsers.filter((u) => u.role === "employee" && departmentsMatch(u.department, dept))
    const deptSup = allUsers.find((u) =>
      dept === "Human Resources"
        ? (u.role === "supervisor" || u.role === "hr") && departmentsMatch(u.department, dept)
        : u.role === "supervisor" && departmentsMatch(u.department, dept),
    )
    employeesByDept.set(dept, deptEmps)
    if (deptSup) supervisorByDept.set(dept, deptSup)
  }

  const today = isoDateOffset(0)
  const yesterday = isoDateOffset(-1)
  const tomorrow = isoDateOffset(1)
  const in3Days = isoDateOffset(3)

  let attendanceSynced = 0
  let fieldRoutesSynced = 0
  let workOrdersSynced = 0

  report("Syncing live daily attendance & field GPS routes", 2, 4, "Updating today's check-ins and multi-stop field shifts...")
  for (const dept of ECG_DEPARTMENTS) {
    const emps = employeesByDept.get(dept) || []
    if (emps.length === 0) continue
    const slug = slugDept(dept)
    const isFieldDept = supportsWorkOrders(dept) || dept === "Health, Safety & Environment (HSE)"
    const fieldSite = ACCRA_WEST_SITES[dept] || {
      ...AVENOR_OFFICE,
      endLabel: AVENOR_OFFICE.label,
      endLat: AVENOR_OFFICE.lat,
      endLng: AVENOR_OFFICE.lng,
    }

    // Employee 0: Active today (Field Ops / HSE start at Avenor HQ and switch mid-shift to Accra West site)
    const emp0 = emps[0]
    const checkIn0 = isoDateTime(today, 7, 52)
    const dutyMode0 = isFieldDept ? "field_work" : "office"
    const loc0 = isFieldDept ? fieldSite.label : AVENOR_OFFICE.label
    const lat0 = isFieldDept ? fieldSite.lat : AVENOR_OFFICE.lat
    const lng0 = isFieldDept ? fieldSite.lng : AVENOR_OFFICE.lng
    const timeline0: DutyTimelineEvent[] = isFieldDept
      ? [
          {
            mode: "office",
            timestamp: checkIn0,
            location: AVENOR_OFFICE.label,
            latitude: AVENOR_OFFICE.lat,
            longitude: AVENOR_OFFICE.lng,
            note: "Morning briefing at Avenor HQ",
          },
          {
            mode: "field_work",
            timestamp: isoDateTime(today, 9, 15),
            location: fieldSite.label,
            latitude: fieldSite.lat,
            longitude: fieldSite.lng,
            note: `Dispatched to ${fieldSite.label} for scheduled ${dept} assignment`,
          },
        ]
      : [
          {
            mode: "office",
            timestamp: checkIn0,
            location: AVENOR_OFFICE.label,
            latitude: AVENOR_OFFICE.lat,
            longitude: AVENOR_OFFICE.lng,
          },
        ]
    const hash0 = await computeCanonicalHash({
      userId: emp0.uid,
      date: today,
      checkIn: checkIn0,
      dutyMode: timeline0[0].mode,
      location: timeline0[0].location,
      latitude: timeline0[0].latitude,
      longitude: timeline0[0].longitude,
    })

    await upsertSeedDoc("attendance", `seed_att_${slug}_today_1`, {
      userId: emp0.uid,
      userName: emp0.name,
      userEmail: emp0.email,
      department: dept,
      date: today,
      checkIn: checkIn0,
      checkOut: null,
      status: isFieldDept ? "field_work" : "in",
      dutyMode: dutyMode0,
      dutyTimeline: timeline0,
      totalBreakTime: 0,
      overtime: 0,
      location: loc0,
      latitude: lat0,
      longitude: lng0,
      approvalStatus: isFieldDept ? "pending" : "not_required",
      blockchainHash: hash0,
      verified: true,
    })
    attendanceSynced++
    if (isFieldDept) fieldRoutesSynced++

    // Employee 1: Present today in Avenor HQ Office
    if (emps[1]) {
      const emp1 = emps[1]
      const checkIn1 = isoDateTime(today, 8, 4)
      const hash1 = await computeCanonicalHash({
        userId: emp1.uid,
        date: today,
        checkIn: checkIn1,
        dutyMode: "office",
        location: AVENOR_OFFICE.label,
        latitude: AVENOR_OFFICE.lat,
        longitude: AVENOR_OFFICE.lng,
      })
      await upsertSeedDoc("attendance", `seed_att_${slug}_today_2`, {
        userId: emp1.uid,
        userName: emp1.name,
        userEmail: emp1.email,
        department: dept,
        date: today,
        checkIn: checkIn1,
        checkOut: null,
        status: "in",
        dutyMode: "office",
        dutyTimeline: [
          {
            mode: "office",
            timestamp: checkIn1,
            location: AVENOR_OFFICE.label,
            latitude: AVENOR_OFFICE.lat,
            longitude: AVENOR_OFFICE.lng,
          },
        ],
        totalBreakTime: 0,
        overtime: 0,
        location: AVENOR_OFFICE.label,
        latitude: AVENOR_OFFICE.lat,
        longitude: AVENOR_OFFICE.lng,
        approvalStatus: "not_required",
        blockchainHash: hash1,
        verified: true,
      })
      attendanceSynced++
    }

    // Completed Yesterday Field Route (Start at Avenor HQ → Primary Field Site → End-of-Day Clock-Out at Secondary Accra West Site)
    const emp2 = emps[2] || emps[0]
    const checkInY = isoDateTime(yesterday, 8, 2)
    const checkOutY = isoDateTime(yesterday, 18, 20)
    const timelineY: DutyTimelineEvent[] = isFieldDept
      ? [
          {
            mode: "office",
            timestamp: checkInY,
            location: AVENOR_OFFICE.label,
            latitude: AVENOR_OFFICE.lat,
            longitude: AVENOR_OFFICE.lng,
            note: "Started shift at ECG Avenor HQ",
          },
          {
            mode: "field_work",
            timestamp: isoDateTime(yesterday, 10, 30),
            location: fieldSite.label,
            latitude: fieldSite.lat,
            longitude: fieldSite.lng,
            note: `Dispatched to ${fieldSite.label} for planned inspection`,
          },
          {
            mode: "emergency_callout",
            timestamp: isoDateTime(yesterday, 14, 15),
            location: fieldSite.endLabel,
            latitude: fieldSite.endLat,
            longitude: fieldSite.endLng,
            note: `Emergency ${dept} call-out at ${fieldSite.endLabel}`,
          },
        ]
      : [
          {
            mode: "office",
            timestamp: checkInY,
            location: AVENOR_OFFICE.label,
            latitude: AVENOR_OFFICE.lat,
            longitude: AVENOR_OFFICE.lng,
          },
        ]
    const hashY = await computeCanonicalHash({
      userId: emp2.uid,
      date: yesterday,
      checkIn: checkInY,
      dutyMode: timelineY[0].mode,
      location: timelineY[0].location,
      latitude: timelineY[0].latitude,
      longitude: timelineY[0].longitude,
    })

    await upsertSeedDoc("attendance", `seed_att_${slug}_yest_1`, {
      userId: emp2.uid,
      userName: emp2.name,
      userEmail: emp2.email,
      department: dept,
      date: yesterday,
      checkIn: checkInY,
      checkOut: checkOutY,
      status: "out",
      dutyMode: isFieldDept ? "emergency_callout" : "office",
      dutyTimeline: timelineY,
      totalBreakTime: 3600,
      overtime: isFieldDept ? 4800 : 1800,
      location: AVENOR_OFFICE.label,
      latitude: AVENOR_OFFICE.lat,
      longitude: AVENOR_OFFICE.lng,
      checkOutLocation: isFieldDept ? fieldSite.endLabel : AVENOR_OFFICE.label,
      checkOutLatitude: isFieldDept ? fieldSite.endLat : AVENOR_OFFICE.lat,
      checkOutLongitude: isFieldDept ? fieldSite.endLng : AVENOR_OFFICE.lng,
      clockOutMethod: isFieldDept ? "field" : "office",
      faultNote: isFieldDept
        ? `Completed ${dept} field route (${fieldSite.label} → ${fieldSite.endLabel}); awaiting supervisor GPS verification.`
        : null,
      approvalStatus: isFieldDept ? "pending" : "approved",
      approvedBy: isFieldDept ? null : supervisorByDept.get(dept)?.name || adminProfile.name,
      blockchainHash: hashY,
      verified: true,
    })
    attendanceSynced++
    if (isFieldDept) fieldRoutesSynced++
  }

  report("Syncing Accra West work order GPS pins", 3, 4, "Mapping distinct substations, feeders, and customer sites...")
  let woSeq = 101
  for (const [deptName, specs] of Object.entries(WORK_ORDER_SPECS)) {
    const dept = deptName as ECGDepartment
    const emps = employeesByDept.get(dept) || []
    if (emps.length === 0) continue
    const slug = slugDept(dept)
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]
      const assignee = emps[i % emps.length]
      await upsertSeedDoc("workOrders", `seed_wo_${slug}_${i + 1}`, {
        ticketNumber: `WO-2026-${woSeq++}`,
        title: spec.title,
        description: spec.description,
        category: spec.category,
        priority: spec.priority,
        status: spec.status,
        department: dept,
        location: spec.location,
        latitude: spec.lat,
        longitude: spec.lng,
        assignedToId: assignee.uid,
        assignedToName: assignee.name,
        assignedToEmail: assignee.email,
        assignedById: adminProfile.uid,
        assignedByName: supervisorByDept.get(dept)?.name || adminProfile.name,
        dueDate: i === 0 ? tomorrow : in3Days,
        startedAt: spec.status === "in_progress" || spec.status === "completed" ? isoDateTime(today, 9, 0) : null,
        completedAt: spec.status === "completed" ? isoDateTime(yesterday, 16, 15) : null,
        completionLatitude: spec.status === "completed" ? spec.lat : null,
        completionLongitude: spec.status === "completed" ? spec.lng : null,
        completionNotes:
          spec.status === "completed" ? "Work verified on site, feeder restored and tested normal." : null,
      })
      workOrdersSynced++
    }
  }

  report("Live Accra West GPS sync complete", 4, 4, "All live shifts, routes, and work order pins updated in Firestore.")
  await createAuditLog({
    eventType: "Live GPS Data Sync",
    description: `${adminProfile.name} synced ${attendanceSynced} live attendance/GPS shifts (${fieldRoutesSynced} multi-stop routes) and ${workOrdersSynced} Accra West work orders to today (${today}).`,
    userRole: adminProfile.role,
    userName: adminProfile.name,
    userEmail: adminProfile.email,
  }).catch(() => {})

  return { attendanceSynced, workOrdersSynced, fieldRoutesSynced }
}

export async function seedDepartmentsAndMockData(
  adminProfile: AppUser,
  options: SeedOptions,
): Promise<SeedResult> {
  const result: SeedResult = {
    executivesCreated: 0,
    supervisorsCreated: 0,
    employeesCreated: 0,
    attendanceCreated: 0,
    workOrdersCreated: 0,
    leavesCreated: 0,
    issuesCreated: 0,
    claimsCreated: 0,
    safetyChecklistsCreated: 0,
    itRequestsCreated: 0,
    auditExceptionsCreated: 0,
    requisitionsCreated: 0,
    shiftRostersCreated: 0,
    payrollsCreated: 0,
    bulletinsCreated: 0,
    skippedExisting: 0,
    warnings: [],
    credentials: [],
  }

  const report = (stage: string, current: number, total: number, detail: string) => {
    options.onProgress?.({ stage, current, total, detail })
  }

  // 1. Load all existing users first
  report("Inspecting existing ECG governance & departments", 1, 10, "Checking executive board, CISO, and department rosters...")
  const initialUsers = await getUsers(adminProfile)
  const executiveCoverage = analyzeExecutiveCoverage(initialUsers)
  const coverage = analyzeDepartmentCoverage(initialUsers)

  for (const exRow of executiveCoverage) {
    if (exRow.existingUser) {
      result.credentials.push({
        department: exRow.template.department,
        name: exRow.existingUser.name,
        gender: exRow.template.gender,
        role: exRow.template.role,
        jobTitle: exRow.existingUser.jobTitle || exRow.template.jobTitle,
        email: exRow.existingUser.email,
        hasAuthLogin: !exRow.existingUser.id.startsWith("usr_"),
        status: "existing",
      })
    }
  }

  // Track already-existing supervisors in credentials directory too
  for (const row of coverage) {
    for (const sup of row.supervisors) {
      const tpl = ECG_SEED_ROSTER.find((t) => t.email.toLowerCase() === sup.email.toLowerCase())
      result.credentials.push({
        department: row.department,
        name: sup.name,
        gender: tpl?.gender || "Female",
        role: "supervisor",
        jobTitle: sup.jobTitle || "Department Head",
        email: sup.email,
        hasAuthLogin: !sup.id.startsWith("usr_"),
        status: "existing",
      })
    }
  }

  const missingExecutives = executiveCoverage
    .filter((r) => !r.covered)
    .map((r) => r.template)

  const missingSupervisors = coverage
    .map((r) => r.missingSupervisorTemplate)
    .filter((t): t is SeedPersonTemplate => Boolean(t))

  const missingEmployees = coverage.flatMap((r) => r.missingEmployeeTemplates)

  // 2. Create missing Executive Board & CISO accounts + Department Heads + Employees
  const totalUserCreates = missingExecutives.length + missingSupervisors.length + missingEmployees.length
  let processedUsers = 0

  for (const exec of missingExecutives) {
    processedUsers++
    report(
      "Creating Executive Board & CISO accounts",
      processedUsers,
      Math.max(1, totalUserCreates),
      `${exec.jobTitle}: ${exec.name} (${exec.gender})`,
    )
    try {
      const created = await createUser({
        name: exec.name,
        email: exec.email,
        department: exec.department,
        jobTitle: exec.jobTitle,
        role: exec.role,
        password: options.provisionSupervisorLogins ? options.defaultPassword : undefined,
        status: "Active",
      })
      result.executivesCreated++
      result.credentials.push({
        department: exec.department,
        name: created.name,
        gender: exec.gender,
        role: exec.role,
        jobTitle: created.jobTitle,
        email: created.email,
        hasAuthLogin: !created.id.startsWith("usr_"),
        status: options.provisionSupervisorLogins ? "created" : "profile_only",
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      try {
        const fallback = await createUser({
          name: exec.name,
          email: exec.email,
          department: exec.department,
          jobTitle: exec.jobTitle,
          role: exec.role,
          status: "Active",
        })
        result.executivesCreated++
        result.warnings.push(`${exec.name} (${exec.jobTitle}): profile created, login skipped (${msg})`)
        result.credentials.push({
          department: exec.department,
          name: fallback.name,
          gender: exec.gender,
          role: exec.role,
          jobTitle: fallback.jobTitle,
          email: fallback.email,
          hasAuthLogin: !fallback.id.startsWith("usr_"),
          status: "profile_only",
        })
      } catch (innerErr) {
        result.warnings.push(
          `Could not create executive ${exec.name} (${exec.jobTitle}): ${
            innerErr instanceof Error ? innerErr.message : String(innerErr)
          }`,
        )
      }
    }
  }

  for (const sup of missingSupervisors) {
    processedUsers++
    report(
      "Creating missing department heads",
      processedUsers,
      Math.max(1, totalUserCreates),
      `${sup.department}: ${sup.name} (${sup.gender})`,
    )
    try {
      const created = await createUser({
        name: sup.name,
        email: sup.email,
        department: sup.department,
        jobTitle: sup.jobTitle,
        role: "supervisor",
        password: options.provisionSupervisorLogins ? options.defaultPassword : undefined,
        status: "Active",
      })
      result.supervisorsCreated++
      result.credentials.push({
        department: sup.department,
        name: created.name,
        gender: sup.gender,
        role: "supervisor",
        jobTitle: created.jobTitle,
        email: created.email,
        hasAuthLogin: !created.id.startsWith("usr_"),
        status: options.provisionSupervisorLogins ? "created" : "profile_only",
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      // Fallback: if Auth email already exists or rate-limited, create Firestore profile without password
      try {
        const fallback = await createUser({
          name: sup.name,
          email: sup.email,
          department: sup.department,
          jobTitle: sup.jobTitle,
          role: "supervisor",
          status: "Active",
        })
        result.supervisorsCreated++
        result.warnings.push(`${sup.name} (${sup.department}): profile created, login skipped (${msg})`)
        result.credentials.push({
          department: sup.department,
          name: fallback.name,
          gender: sup.gender,
          role: "supervisor",
          jobTitle: fallback.jobTitle,
          email: fallback.email,
          hasAuthLogin: !fallback.id.startsWith("usr_"),
          status: "profile_only",
        })
      } catch (innerErr) {
        result.warnings.push(
          `Could not create supervisor ${sup.name} (${sup.department}): ${
            innerErr instanceof Error ? innerErr.message : String(innerErr)
          }`,
        )
      }
    }
  }

  // 3. Create missing Departmental Employees (topping up every department to 3 employees)
  for (const emp of missingEmployees) {
    processedUsers++
    report(
      "Creating departmental team members",
      processedUsers,
      Math.max(1, totalUserCreates),
      `${emp.department}: ${emp.name} (${emp.gender})`,
    )
    try {
      const created = await createUser({
        name: emp.name,
        email: emp.email,
        department: emp.department,
        jobTitle: emp.jobTitle,
        role: "employee",
        password: options.provisionEmployeeLogins ? options.defaultPassword : undefined,
        status: "Active",
      })
      result.employeesCreated++
      result.credentials.push({
        department: emp.department,
        name: created.name,
        gender: emp.gender,
        role: "employee",
        jobTitle: created.jobTitle,
        email: created.email,
        hasAuthLogin: !created.id.startsWith("usr_"),
        status: options.provisionEmployeeLogins ? "created" : "profile_only",
      })
    } catch (err) {
      result.warnings.push(
        `Could not create employee ${emp.name} (${emp.department}): ${
          err instanceof Error ? err.message : String(err)
        }`,
      )
    }
  }

  if (!options.seedOperationalData) {
    await createAuditLog({
      eventType: "Department Roster Seed",
      description: `${adminProfile.name} seeded ${result.supervisorsCreated} department head(s) and ${result.employeesCreated} employee(s) across ECG departments`,
      userRole: adminProfile.role,
      userName: adminProfile.name,
      userEmail: adminProfile.email,
    }).catch(() => {})
    return result
  }

  // 4. Reload live users so we have real UIDs for EVERY department's employees & supervisors
  report("Syncing directory for operational mock data", 1, 10, "Loading all department rosters...")
  const allUsers = await getUsers(adminProfile)
  const employeesByDept = new Map<ECGDepartment, AppUser[]>()
  const supervisorByDept = new Map<ECGDepartment, AppUser>()

  for (const dept of ECG_DEPARTMENTS) {
    const deptEmps = allUsers.filter((u) => u.role === "employee" && departmentsMatch(u.department, dept))
    const deptSup = allUsers.find((u) =>
      dept === "Human Resources"
        ? (u.role === "supervisor" || u.role === "hr") && departmentsMatch(u.department, dept)
        : u.role === "supervisor" && departmentsMatch(u.department, dept),
    )
    employeesByDept.set(dept, deptEmps)
    if (deptSup) supervisorByDept.set(dept, deptSup)
  }

  const today = isoDateOffset(0)
  const yesterday = isoDateOffset(-1)
  const tomorrow = isoDateOffset(1)
  const in3Days = isoDateOffset(3)
  const in5Days = isoDateOffset(5)
  const in7Days = isoDateOffset(7)
  const currentMonth = today.slice(0, 7)

  // 5 & 6. Live Attendance Shifts, Multi-Stop Field GPS Routes, and Accra West Work Orders
  report("Syncing live attendance & Accra West GPS work orders", 2, 10, "Updating today's check-ins, multi-stop field routes, and substation pins...")
  const gpsSync = await syncLiveOperationalGpsData(adminProfile)
  result.attendanceCreated += gpsSync.attendanceSynced
  result.workOrdersCreated += gpsSync.workOrdersSynced

  // 7. Leave Requests (all 15 departments — 1 pending + 1 approved where available)
  report("Seeding departmental leave requests", 4, 10, "Creating pending leave approvals for every department head...")
  const leaveTypes = ["Annual Leave", "Medical Leave", "Personal Leave", "Study Leave"]
  let lvIdx = 0
  for (const dept of ECG_DEPARTMENTS) {
    const emps = employeesByDept.get(dept) || []
    if (emps.length === 0) continue
    const slug = slugDept(dept)
    const emp = emps[emps.length - 1]
    const leaveType = leaveTypes[lvIdx % leaveTypes.length]
    lvIdx++
    const wrote = await writeIfMissing("leaveRequests", `seed_lv_${slug}_1`, {
      userId: emp.uid,
      userName: emp.name,
      department: dept,
      leaveType,
      startDate: in3Days,
      endDate: in5Days,
      days: 3,
      reason: `Scheduled ${leaveType.toLowerCase()} request for family and personal commitments with handover completed.`,
      status: "pending",
    })
    if (wrote) result.leavesCreated++
    else result.skippedExisting++
  }

  // 8. Departmental Issues & Incidents (all 15 departments)
  report("Seeding departmental issues & incidents", 5, 10, "Adding operational, safety, and IT tickets...")
  for (const dept of ECG_DEPARTMENTS) {
    const emps = employeesByDept.get(dept) || []
    if (emps.length === 0) continue
    const slug = slugDept(dept)
    const reporter = emps[0]
    const isHSE = dept === "Health, Safety & Environment (HSE)"
    const isIT = dept === "Information Technology (IT)"
    const wrote = await writeIfMissing("issues", `seed_iss_${slug}_1`, {
      reporterId: reporter.uid,
      reporterName: reporter.name,
      department: dept,
      issueType: isHSE ? "Safety Hazard" : isIT ? "System Access / Network" : "Operational Support",
      title: isHSE
        ? "Low-Hanging LV Service Cable Near School Crossing"
        : isIT
          ? "VPN Latency Affecting Regional Billing Terminal Sync"
          : `${dept} Field Tablet & Roster Sync Delay`,
      description: isHSE
        ? "Observed low clearance overhead conductor along Weija corridor; barricading and urgent line lift required."
        : isIT
          ? "Intermittent packet loss observed on the Avenor primary link during peak billing reconciliation hours."
          : `Team member in ${dept} flagged intermittent sync delay when uploading shift attachments from Accra West.`,
      status: "pending",
      priority: isHSE || isIT ? "high" : "medium",
      notes: "",
      routingTarget: isHSE ? "hse" : isIT ? "admin" : "department",
      escalated: false,
    })
    if (wrote) result.issuesCreated++
    else result.skippedExisting++
  }

  // 9. Finance Allowance & Expense Claims + Payroll Batch
  report("Seeding finance expense claims & payroll", 6, 10, "Adding GHS field call-out claims and payroll batch...")
  const claimConfigs: Array<{
    dept: ECGDepartment
    category: string
    amount: number
    description: string
    status: "pending" | "approved" | "paid"
    receiptRef: string
  }> = [
    {
      dept: "Engineering",
      category: "Emergency Call-Out Allowance",
      amount: 320,
      description: "Late-evening substation protection relay restoration at Achimota BSP.",
      status: "pending",
      receiptRef: "ECG-CO-2026-401",
    },
    {
      dept: "Distribution",
      category: "Field Transport & Fuel",
      amount: 450,
      description: "Emergency pickup fuel top-up during Odorkor 11kV line fault restoration.",
      status: "pending",
      receiptRef: "GOIL-AVN-8821",
    },
    {
      dept: "Metering",
      category: "Field Subsistence / Meals",
      amount: 185,
      description: "Full-day bulk meter audit across North Industrial Area commercial premises.",
      status: "pending",
      receiptRef: "MTR-EXP-209",
    },
    {
      dept: "Operations",
      category: "Emergency Call-Out Allowance",
      amount: 290,
      description: "After-hours feeder switching and ring isolation at Kaneshie substation.",
      status: "pending",
      receiptRef: "OPS-CO-118",
    },
    {
      dept: "Technical Services",
      category: "Tools & Field Consumables",
      amount: 540,
      description: "Emergency insulating tape, cable lugs, and silica gel desiccant for RMU servicing.",
      status: "approved",
      receiptRef: "TS-INV-554",
    },
    {
      dept: "Customer Service",
      category: "Field Transport & Fuel",
      amount: 160,
      description: "Customer premise inspection rounds across Darkuman and Odorkor service zones.",
      status: "paid",
      receiptRef: "CS-TRN-312",
    },
  ]

  const financeHeadName = supervisorByDept.get("Finance")?.name || adminProfile.name
  for (let i = 0; i < claimConfigs.length; i++) {
    const cfg = claimConfigs[i]
    const emps = employeesByDept.get(cfg.dept) || []
    if (emps.length === 0) continue
    const claimant = emps[0]
    const wrote = await writeIfMissing("expenseClaims", `seed_clm_${i + 1}`, {
      claimNumber: `CLM-2026-${201 + i}`,
      userId: claimant.uid,
      userName: claimant.name,
      userEmail: claimant.email,
      department: cfg.dept,
      category: cfg.category,
      amount: cfg.amount,
      currency: "GHS",
      expenseDate: yesterday,
      description: cfg.description,
      receiptReference: cfg.receiptRef,
      status: cfg.status,
      reviewedBy: cfg.status === "pending" ? null : financeHeadName,
      reviewComment: cfg.status === "pending" ? null : "Verified against field dispatch log and receipt.",
      reviewedAt: cfg.status === "pending" ? null : isoDateTime(today, 9, 30),
      paymentReference: cfg.status === "paid" ? `PV-FIN-${currentMonth}-0${i + 1}` : null,
      paidAt: cfg.status === "paid" ? isoDateTime(today, 10, 15) : null,
    })
    if (wrote) result.claimsCreated++
    else result.skippedExisting++
  }

  const wrotePayroll = await writeIfMissing("payrolls", `seed_pay_${currentMonth.replace("-", "_")}`, {
    month: currentMonth,
    department: "All Departments",
    status: "draft",
    totalAmount: Math.max(allUsers.length, 45) * 4850,
    employeeCount: allUsers.length,
    createdBy: adminProfile.uid,
  })
  if (wrotePayroll) result.payrollsCreated++
  else result.skippedExisting++

  // 10. HSE Pre-Shift Safety & PPE Checklists
  report("Seeding HSE safety & PPE checklists", 7, 10, "Logging pre-shift PPE sign-offs and hazard follow-ups...")
  const hseHeadName = supervisorByDept.get("Health, Safety & Environment (HSE)")?.name || adminProfile.name
  const safetyDepts: ECGDepartment[] = [
    "Engineering",
    "Operations",
    "Distribution",
    "Technical Services",
    "Metering",
    "Customer Service",
    "Health, Safety & Environment (HSE)",
  ]
  for (let i = 0; i < safetyDepts.length; i++) {
    const dept = safetyDepts[i]
    const emps = employeesByDept.get(dept) || []
    if (emps.length === 0) continue
    const worker = emps[0]
    const site = ACCRA_WEST_SITES[dept] || AVENOR_OFFICE
    const isFlagged = i === 1 || i === 2
    const isCleared = i === 5
    const ppeItems = isFlagged
      ? ["Hard Hat", "Safety Boots", "High-Vis Vest", "Voltage Tester"]
      : ["Hard Hat", "Insulated Gloves", "Safety Boots", "High-Vis Vest", "Voltage Tester", "Arc-Flash Shield"]
    const wrote = await writeIfMissing("safetyChecklists", `seed_hse_${i + 1}`, {
      checklistNumber: `HSE-2026-${301 + i}`,
      userId: worker.uid,
      userName: worker.name,
      userEmail: worker.email,
      department: dept,
      shiftDate: today,
      workLocation: site.label,
      ppeItems,
      allPpeVerified: !isFlagged,
      hazardAssessment: isFlagged
        ? "Overhead wet-weather slip risk and damaged insulated glove cuff detected during pre-shift check."
        : "Site perimeter cordoned, live-line isolation verified, and lock-out/tag-out confirmed.",
      incidentFlag: isFlagged,
      incidentSummary: isFlagged
        ? "Requested replacement Class 2 insulated gloves and HSE site verification before energization."
        : null,
      status: isFlagged ? "action_required" : isCleared ? "cleared" : "submitted",
      hseReviewerName: isCleared ? hseHeadName : null,
      hseFollowUpNotes: isCleared ? "All PPE verified compliant for field dispatch." : null,
      reviewedAt: isCleared ? isoDateTime(today, 8, 45) : null,
    })
    if (wrote) result.safetyChecklistsCreated++
    else result.skippedExisting++
  }

  // 11. IT Equipment, Asset & Access Requests
  report("Seeding IT asset & access requests", 8, 10, "Creating hardware, radio, and access provisioning tickets...")
  const itHeadName = supervisorByDept.get("Information Technology (IT)")?.name || adminProfile.name
  const itConfigs: Array<{
    dept: ECGDepartment
    requestType: "equipment" | "software" | "system_access" | "repair"
    itemName: string
    priority: "low" | "medium" | "high" | "urgent"
    justification: string
    status: "pending" | "in_progress" | "fulfilled"
    assetTag?: string
  }> = [
    {
      dept: "Metering",
      requestType: "equipment",
      itemName: "Rugged Field Android Tablet (GPS + Barcode)",
      priority: "high",
      justification: "Required for smart meter commissioning and offline GPS photo capture in Lapaz zone.",
      status: "pending",
    },
    {
      dept: "Finance",
      requestType: "system_access",
      itemName: "SAP Payroll Reconciliation Read/Approve Role",
      priority: "high",
      justification: "Needed to reconcile monthly field call-out claims against regional payroll batches.",
      status: "pending",
    },
    {
      dept: "Distribution",
      requestType: "repair",
      itemName: "Motorola VHF Field Dispatch Radio",
      priority: "urgent",
      justification: "Intermittent push-to-talk audio on emergency fault patrol truck #AW-07.",
      status: "in_progress",
      assetTag: "ECG-AW-RAD-074",
    },
    {
      dept: "Legal",
      requestType: "software",
      itemName: "PDF Digital Signature & Contract Redline License",
      priority: "medium",
      justification: "Required for reviewing wayleave agreements and vendor SLA amendments.",
      status: "pending",
    },
    {
      dept: "Internal Audit",
      requestType: "system_access",
      itemName: "Read-Only Audit Export & Ledger Verification Access",
      priority: "medium",
      justification: "Quarterly attendance and allowance compliance sampling across Accra West.",
      status: "fulfilled",
      assetTag: "ECG-AW-IAM-119",
    },
    {
      dept: "Commercial",
      requestType: "equipment",
      itemName: "Dell Latitude 5440 Work Laptop",
      priority: "medium",
      justification: "Replacement for aging billing workstation assigned to Key Accounts unit.",
      status: "fulfilled",
      assetTag: "ECG-AW-LAP-308",
    },
  ]

  for (let i = 0; i < itConfigs.length; i++) {
    const cfg = itConfigs[i]
    const emps = employeesByDept.get(cfg.dept) || []
    if (emps.length === 0) continue
    const requester = emps[0]
    const wrote = await writeIfMissing("itRequests", `seed_itr_${i + 1}`, {
      requestNumber: `ITR-2026-${401 + i}`,
      userId: requester.uid,
      userName: requester.name,
      userEmail: requester.email,
      department: cfg.dept,
      requestType: cfg.requestType,
      itemName: cfg.itemName,
      assetTag: cfg.assetTag || null,
      priority: cfg.priority,
      justification: cfg.justification,
      status: cfg.status,
      assignedToName: cfg.status === "pending" ? null : itHeadName,
      resolutionNotes:
        cfg.status === "fulfilled"
          ? "Asset tagged, configured on ECG domain, and handed over with signed receipt."
          : cfg.status === "in_progress"
            ? "Bench diagnostics underway; replacement handset allocated."
            : null,
      reviewedBy: cfg.status === "pending" ? null : itHeadName,
      fulfilledAt: cfg.status === "fulfilled" ? isoDateTime(yesterday, 15, 20) : null,
    })
    if (wrote) result.itRequestsCreated++
    else result.skippedExisting++
  }

  // 12. Internal Audit Exceptions & Compliance Sign-Off
  report("Seeding audit exceptions & compliance findings", 9, 10, "Creating formal audit findings across departments...")
  const auditHeadName = supervisorByDept.get("Internal Audit")?.name || adminProfile.name
  const auditConfigs: Array<{
    targetDepartment: ECGDepartment
    title: string
    category: string
    severity: "low" | "medium" | "high" | "critical"
    findingSummary: string
    recommendation: string
    status: "open" | "remediation_submitted" | "closed"
    remediationResponse?: string
  }> = [
    {
      targetDepartment: "Finance",
      title: "Unsigned Fuel Receipts on Two Emergency Call-Out Claims",
      category: "Allowance & Expense Controls",
      severity: "high",
      findingSummary: "Sample check found two fuel reimbursement vouchers missing supervisor counter-signatures prior to approval.",
      recommendation: "Enforce mandatory GPS shift linkage and digital receipt reference verification before claim disbursement.",
      status: "remediation_submitted",
      remediationResponse: "Finance checklist updated; both vouchers now attached with supervisor GPS approval references.",
    },
    {
      targetDepartment: "Distribution",
      title: "Delayed End-of-Day Field GPS Sign-Off (>48 Hours)",
      category: "Attendance Integrity",
      severity: "medium",
      findingSummary: "Four completed field shifts remained in pending approval state beyond the 48-hour regional SLA.",
      recommendation: "Review the Field GPS Inspector queue daily before 10:00 AM.",
      status: "open",
    },
    {
      targetDepartment: "Procurement",
      title: "Three-Quote Comparison Missing on Urgent Stores Purchase",
      category: "Procurement Compliance",
      severity: "high",
      findingSummary: "Emergency cable lug procurement lacked documented third vendor quotation in the stores file.",
      recommendation: "Attach sole-source waiver or three competitive quotes to every requisition above GHS 5,000.",
      status: "open",
    },
    {
      targetDepartment: "Human Resources",
      title: "Shift Roster Publication Lead Time Below 5-Day Policy",
      category: "Workforce Governance",
      severity: "low",
      findingSummary: "Two standby call-out rosters were published less than 48 hours ahead of weekend duty.",
      recommendation: "Publish regional shift rosters at least 5 business days in advance.",
      status: "remediation_submitted",
      remediationResponse: "HR has enabled weekly Monday roster reviews with all 15 department heads.",
    },
    {
      targetDepartment: "Metering",
      title: "Bulk Meter Seal Register Reconciliation Variance",
      category: "Revenue Protection",
      severity: "medium",
      findingSummary: "Two issued security seals were not logged against completed work order tickets.",
      recommendation: "Log serial seal numbers in work order completion notes before closing metering jobs.",
      status: "closed",
      remediationResponse: "Both seal serial numbers reconciled and verified on site.",
    },
    {
      targetDepartment: "Engineering",
      title: "Pre-Shift PPE Sign-Off Missing on Transformer Oil Sampling",
      category: "HSE & Field Compliance",
      severity: "high",
      findingSummary: "One substation visit had a completed work order without a corresponding pre-shift PPE checklist.",
      recommendation: "Require pre-shift Safety & PPE submission prior to starting all substation work orders.",
      status: "open",
    },
  ]

  for (let i = 0; i < auditConfigs.length; i++) {
    const cfg = auditConfigs[i]
    const targetHeadName = supervisorByDept.get(cfg.targetDepartment)?.name || `${cfg.targetDepartment} Head`
    const wrote = await writeIfMissing("auditExceptions", `seed_aud_${i + 1}`, {
      reportNumber: `AUD-2026-${501 + i}`,
      title: cfg.title,
      category: cfg.category,
      severity: cfg.severity,
      targetDepartment: cfg.targetDepartment,
      findingSummary: cfg.findingSummary,
      recommendation: cfg.recommendation,
      dueDate: in7Days,
      status: cfg.status,
      raisedById: adminProfile.uid,
      raisedByName: auditHeadName,
      remediationResponse: cfg.remediationResponse || null,
      remediationBy: cfg.remediationResponse ? targetHeadName : null,
      remediationAt: cfg.remediationResponse ? isoDateTime(yesterday, 16, 40) : null,
      complianceSignOffBy: cfg.status === "closed" ? auditHeadName : null,
      complianceSignOffNotes:
        cfg.status === "closed" ? "Supporting evidence verified; exception formally closed." : null,
      signedOffAt: cfg.status === "closed" ? isoDateTime(today, 9, 10) : null,
    })
    if (wrote) result.auditExceptionsCreated++
    else result.skippedExisting++
  }

  // 13. Office Requisitions & Shift Rosters (all 15 departments)
  report("Seeding office requisitions & shift rosters", 10, 10, "Publishing requisitions and shift schedules across all 15 departments...")
  const reqConfigs: Array<{
    requesterDept: ECGDepartment
    targetUnit: string
    category: string
    title: string
    description: string
    quantity: number
    estimatedCostGhs: number
    priority: "low" | "medium" | "high" | "urgent"
    status: "pending" | "approved" | "fulfilled"
  }> = [
    {
      requesterDept: "Distribution",
      targetUnit: "Procurement",
      category: "Stores & Field Materials",
      title: "11kV Porcelain Pin Insulators & Aluminum Binding Wire",
      description: "Replenish Avenor emergency line maintenance stock ahead of rainy season patrols.",
      quantity: 40,
      estimatedCostGhs: 6800,
      priority: "high",
      status: "pending",
    },
    {
      requesterDept: "Health, Safety & Environment (HSE)",
      targetUnit: "Procurement",
      category: "PPE & Safety Gear",
      title: "Class 2 High-Voltage Insulated Gloves (Pairs)",
      description: "Replacement insulated gloves for field crews following weekly PPE inspection.",
      quantity: 15,
      estimatedCostGhs: 4950,
      priority: "urgent",
      status: "pending",
    },
    {
      requesterDept: "Engineering",
      targetUnit: "Administration",
      category: "Fleet & Vehicle Dispatch",
      title: "4x4 Crew Pickup Allocation for Achimota BSP Audit",
      description: "Request dedicated regional pickup with ladder rack for two-day substation inspection.",
      quantity: 1,
      estimatedCostGhs: 650,
      priority: "medium",
      status: "pending",
    },
    {
      requesterDept: "Commercial",
      targetUnit: "Legal",
      category: "Legal & Wayleave Review",
      title: "Review Bulk Supply Power Purchase SLA Addendum",
      description: "Legal sign-off needed on updated industrial tariff agreement for Spintex/West cluster.",
      quantity: 1,
      estimatedCostGhs: 0,
      priority: "high",
      status: "pending",
    },
    {
      requesterDept: "Customer Service",
      targetUnit: "Human Resources",
      category: "Staff Training & Onboarding",
      title: "Customer De-Escalation & Smart Metering Refresher",
      description: "Half-day workshop for front-desk and field liaison officers at Avenor regional office.",
      quantity: 12,
      estimatedCostGhs: 2400,
      priority: "medium",
      status: "approved",
    },
    {
      requesterDept: "Metering",
      targetUnit: "Commercial",
      category: "Billing & Tariff Support",
      title: "Bulk Customer Account Reclassification Batch",
      description: "Verify commercial-to-industrial tariff codes for 8 newly commissioned bulk meters.",
      quantity: 8,
      estimatedCostGhs: 0,
      priority: "medium",
      status: "fulfilled",
    },
  ]

  for (let i = 0; i < reqConfigs.length; i++) {
    const cfg = reqConfigs[i]
    const emps = employeesByDept.get(cfg.requesterDept) || []
    if (emps.length === 0) continue
    const requester = emps[0]
    const approver = supervisorByDept.get(cfg.targetUnit as ECGDepartment)?.name || adminProfile.name
    const wrote = await writeIfMissing("officeRequisitions", `seed_req_${i + 1}`, {
      reqNumber: `REQ-2026-${601 + i}`,
      requesterId: requester.uid,
      requesterName: requester.name,
      requesterEmail: requester.email,
      department: cfg.requesterDept,
      targetUnit: cfg.targetUnit,
      category: cfg.category,
      title: cfg.title,
      description: cfg.description,
      quantity: cfg.quantity,
      estimatedCostGhs: cfg.estimatedCostGhs,
      priority: cfg.priority,
      neededByDate: in5Days,
      status: cfg.status,
      approverName: cfg.status === "pending" ? null : approver,
      approverComment:
        cfg.status === "pending" ? null : `Approved by ${cfg.targetUnit} lead for scheduled processing.`,
      approvedAt: cfg.status === "pending" ? null : isoDateTime(yesterday, 14, 0),
      fulfilledAt: cfg.status === "fulfilled" ? isoDateTime(today, 9, 0) : null,
    })
    if (wrote) result.requisitionsCreated++
    else result.skippedExisting++
  }

  // Shift Rosters for ALL 15 departments (2 employees per department for tomorrow & in 3 days)
  for (const dept of ECG_DEPARTMENTS) {
    const emps = employeesByDept.get(dept) || []
    if (emps.length === 0) continue
    const slug = slugDept(dept)
    const isFieldDept = supportsWorkOrders(dept) || dept === "Health, Safety & Environment (HSE)"
    const site = ACCRA_WEST_SITES[dept] || AVENOR_OFFICE
    const publisherName = supervisorByDept.get(dept)?.name || adminProfile.name

    for (let i = 0; i < Math.min(2, emps.length); i++) {
      const emp = emps[i]
      const shiftType = isFieldDept
        ? i === 0
          ? "field_duty"
          : "standby_callout"
        : "day_office"
      const wrote = await writeIfMissing("shiftRosters", `seed_rst_${slug}_${i + 1}`, {
        department: dept,
        employeeId: emp.uid,
        employeeName: emp.name,
        employeeEmail: emp.email,
        shiftDate: i === 0 ? tomorrow : in3Days,
        shiftType,
        startTime: shiftType === "standby_callout" ? "16:00" : "08:00",
        endTime: shiftType === "standby_callout" ? "23:00" : "17:00",
        location: isFieldDept ? site.label : AVENOR_OFFICE.label,
        notes:
          shiftType === "standby_callout"
            ? `Evening standby call-out duty for ${dept} Accra West corridor.`
            : shiftType === "field_duty"
              ? `Scheduled field dispatch starting from Avenor regional office.`
              : `Standard Avenor regional office shift.`,
        publishedById: adminProfile.uid,
        publishedByName: publisherName,
      })
      if (wrote) result.shiftRostersCreated++
      else result.skippedExisting++
    }
  }

  // 14. Executive Board, Directorate & Independent CISO Mockup Governance Records
  report("Seeding CISO & Executive governance workflows", 10, 10, "Adding CISO security incidents, advisories, IT compliance finding, and executive escalations...")
  const cisoUser = allUsers.find((u) => u.role === "ciso")
  const cisoDisplayName = cisoUser ? `${cisoUser.name} (CISO)` : "Samuel Koranteng (CISO)"
  const commDirector = allUsers.find(
    (u) => u.role === "director" && departmentsMatch(u.department, "Directorate of Commercial & Customer Operations"),
  )
  const finDirector = allUsers.find(
    (u) => u.role === "director" && departmentsMatch(u.department, "Directorate of Finance & Supply Chain"),
  )
  const engHead = supervisorByDept.get("Engineering")
  const finHead = supervisorByDept.get("Finance")
  const itHead = supervisorByDept.get("Information Technology (IT)")
  const opsEmp = (employeesByDept.get("Operations") || [])[0]
  const itEmp = (employeesByDept.get("Information Technology (IT)") || [])[0]

  // 14a. CISO Security Incidents (routed independently to CISO, NOT System Admin)
  if (opsEmp) {
    const wroteSec1 = await writeIfMissing("issues", "seed_iss_ciso_1", {
      reporterId: opsEmp.uid,
      reporterName: opsEmp.name,
      department: "Operations",
      issueType: "GPS Spoofing / Attendance Tampering",
      title: "Suspected Mock-GPS Coordinates on Field Clock-Out",
      description:
        "Detected impossible travel velocity between Avenor office check-in and Kaneshie field clock-out within 3 minutes; flagged for independent CISO investigation.",
      status: "pending",
      priority: "high",
      notes: "",
      routingTarget: "ciso",
      escalated: false,
    })
    if (wroteSec1) result.issuesCreated++
    else result.skippedExisting++
  }

  if (itEmp) {
    const wroteSec2 = await writeIfMissing("issues", "seed_iss_ciso_2", {
      reporterId: itEmp.uid,
      reporterName: itEmp.name,
      department: "Information Technology (IT)",
      issueType: "Unauthorized Access / Suspicious Activity",
      title: "Repeated Off-Hours Privileged Portal Sign-In Attempts",
      description:
        "Alert triggered on multiple failed login attempts targeting payroll & user administration endpoints outside Accra West office hours.",
      status: "in-progress",
      priority: "high",
      notes: "CISO Office correlating audit trail timestamps and IP sessions.",
      routingTarget: "ciso",
      escalated: false,
    })
    if (wroteSec2) result.issuesCreated++
    else result.skippedExisting++
  }

  // 14b. CISO Security Advisories in Bulletins
  const cisoBulletins = [
    {
      id: "seed_bul_ciso_1",
      title: "CISO Advisory: Mandatory Password Rotation & Anti-Phishing Verification",
      content:
        "All ECG Accra West staff and privileged operators must verify official sender addresses before signing in or approving field allowance vouchers. Report suspicious login alerts immediately via Report Issue -> Unauthorized Access (routed directly to the CISO Office).",
      priority: "high" as const,
    },
    {
      id: "seed_bul_ciso_2",
      title: "CISO Policy: Cryptographic Attendance Integrity & Field GPS Compliance",
      content:
        "Every attendance check-in, mid-shift duty switch, and field clock-out is SHA-256 hashed and audited independently by the CISO Office. Disabling location services or using mock GPS tools on company devices is a compliance violation.",
      priority: "medium" as const,
    },
  ]
  for (const bul of cisoBulletins) {
    const wroteBul = await writeIfMissing("bulletins", bul.id, {
      title: bul.title,
      content: bul.content,
      priority: bul.priority,
      authorId: adminProfile.uid,
      authorName: cisoDisplayName,
    })
    if (wroteBul) result.bulletinsCreated++
    else result.skippedExisting++
  }

  // 14c. CISO Security Compliance Exception targeting IT / System Admin (Separation of Duties proof!)
  const wroteCisoAudit = await writeIfMissing("auditExceptions", "seed_aud_ciso_1", {
    reportNumber: "SEC-2026-901",
    title: "Quarterly Privileged System Admin Access & MFA Enforcement Review",
    category: "Information Security & Access Control",
    severity: "high",
    targetDepartment: "Information Technology (IT)",
    findingSummary:
      "CISO Office quarterly security review identified two service desk accounts awaiting MFA enrollment and recommended formal separation of System Admin operational changes from audit sign-offs.",
    recommendation:
      "Complete MFA onboarding for all IT privileged staff and log change ticket IDs before modifying regional attendance schedule policies.",
    dueDate: in7Days,
    status: "open",
    raisedById: adminProfile.uid,
    raisedByName: cisoDisplayName,
    remediationResponse: null,
    remediationBy: null,
    remediationAt: null,
    complianceSignOffBy: null,
    complianceSignOffNotes: null,
    signedOffAt: null,
  })
  if (wroteCisoAudit) result.auditExceptionsCreated++
  else result.skippedExisting++

  // 14d. Upward Leadership Leave Requests (Dept Heads -> Directorate Heads; Director -> Managing Director)
  if (engHead) {
    const wroteLvEng = await writeIfMissing("leaveRequests", "seed_lv_exec_eng_head", {
      userId: engHead.uid,
      userName: engHead.name,
      department: "Engineering",
      leaveType: "Annual Leave",
      startDate: in5Days,
      endDate: in7Days,
      days: 3,
      reason: "Scheduled leadership annual leave; Senior Protection Engineer designated as acting officer for Achimota BSP.",
      status: "pending",
    })
    if (wroteLvEng) result.leavesCreated++
    else result.skippedExisting++
  }

  if (finHead) {
    const wroteLvFin = await writeIfMissing("leaveRequests", "seed_lv_exec_fin_head", {
      userId: finHead.uid,
      userName: finHead.name,
      department: "Finance",
      leaveType: "Study Leave",
      startDate: in3Days,
      endDate: in5Days,
      days: 3,
      reason: "Attending Institute of Chartered Accountants Ghana (ICAG) public sector payroll compliance workshop.",
      status: "pending",
    })
    if (wroteLvFin) result.leavesCreated++
    else result.skippedExisting++
  }

  if (commDirector) {
    const wroteLvDir = await writeIfMissing("leaveRequests", "seed_lv_exec_dir_comm", {
      userId: commDirector.uid,
      userName: commDirector.name,
      department: "Directorate of Commercial & Customer Operations",
      leaveType: "Annual Leave",
      startDate: in5Days,
      endDate: in7Days,
      days: 3,
      reason: "Executive annual leave request routed to the Managing Director; Metering Head covering operational sign-offs.",
      status: "pending",
    })
    if (wroteLvDir) result.leavesCreated++
    else result.skippedExisting++
  }

  // 14e. Upward Leadership Operational Escalations (Dept Heads -> Directors; Director -> Managing Director)
  if (engHead) {
    const wroteIssDir1 = await writeIfMissing("issues", "seed_iss_dir_tech_1", {
      reporterId: engHead.uid,
      reporterName: engHead.name,
      department: "Engineering",
      issueType: "Operational Support",
      title: "Cross-Unit Protection Relay Spares Approval Needed for Accra West Ring",
      description:
        "Engineering requires Directorate authorization to reallocate two spare 11kV protection relays from Technical Services stores for Achimota BSP.",
      status: "pending",
      priority: "high",
      notes: "",
      routingTarget: "director",
      escalated: false,
    })
    if (wroteIssDir1) result.issuesCreated++
    else result.skippedExisting++
  }

  if (itHead) {
    const wroteIssDir2 = await writeIfMissing("issues", "seed_iss_dir_corp_1", {
      reporterId: itHead.uid,
      reporterName: itHead.name,
      department: "Information Technology (IT)",
      issueType: "Operational Support",
      title: "Approval for Redundant Fiber Failover Link at Avenor Data Room",
      description:
        "Requesting Corporate Services & Technology Directorate sign-off for secondary ISP failover to prevent billing and attendance sync interruptions.",
      status: "pending",
      priority: "medium",
      notes: "",
      routingTarget: "director",
      escalated: false,
    })
    if (wroteIssDir2) result.issuesCreated++
    else result.skippedExisting++
  }

  if (finDirector) {
    const wroteIssMd = await writeIfMissing("issues", "seed_iss_md_exec_1", {
      reporterId: finDirector.uid,
      reporterName: finDirector.name,
      department: "Directorate of Finance & Supply Chain",
      issueType: "Other Operational / Governance Issue",
      title: "Q2 Regional Field Allowance Cap Adjustment for Emergency Storm Outages",
      description:
        "Requesting Managing Director executive authorization to raise Accra West monthly emergency call-out allowance ceiling by 15% ahead of peak rainy season.",
      status: "pending",
      priority: "high",
      notes: "",
      routingTarget: "md",
      escalated: false,
    })
    if (wroteIssMd) result.issuesCreated++
    else result.skippedExisting++
  }

  await createAuditLog({
    eventType: "Department Mock Data Seeded",
    description: `${adminProfile.name} populated ECG governance & departments: +${result.executivesCreated} executives/CISO, +${result.supervisorsCreated} heads, +${result.employeesCreated} staff, +${result.attendanceCreated} attendance, +${result.workOrdersCreated} work orders, +${result.leavesCreated} leaves, +${result.issuesCreated} issues, +${result.claimsCreated} claims, +${result.safetyChecklistsCreated} PPE checklists, +${result.itRequestsCreated} IT requests, +${result.auditExceptionsCreated} audit findings, +${result.bulletinsCreated} CISO advisories.`,
    userRole: adminProfile.role,
    userName: adminProfile.name,
    userEmail: adminProfile.email,
  }).catch(() => {})

  return result
}
