export type CaseType = "HWC" | "RR" | "RCA" | "Implement" | string; // Allow string for flexibility if types can vary

export type ImageData = {
  src: string; // เพิ่ม src สำหรับภาพ
  description?: string; // description แบบ optional
};


export type Contact = {
  contactType: string;
  contactValue: string;
  isDefault: boolean;
};

export type Employee = {
  contact_id: string;
  id?: number;
  name: string;
  surname?: string;
  position: string;
  email?: string; 
  tel?: string;   
  contacts: {
    contactType: string;
    contactValue: string;
    isDefault: boolean;
  }[];
};

export function getUserRoles(): string[] {
  try {
    return JSON.parse(localStorage.getItem('roles') || '[]');
  } catch {
    return [];
  }
}

export type SubCompany = {
  id: number;
  name: string;
  detail: string; // ใช้ 'detail' แทน 'details'
  addr: string;   // ใช้ 'addr' แทน 'address'
  postcode: string;
  tax_id: string;
  employees: Employee[];
};

// เพิ่มประเภทใหม่สำหรับ CompanyDetails
export type CompanyDetails = {
  companyName: string;
  detail: string;
  tax_id: string;
  addr: string;
  postcode: string;
};




// เพิ่มประเภทใหม่สำหรับ ContactPoint
export type ContactPoint = {
  name: string;
  position: string;
  contact: string;
};

// เพิ่มประเภทใหม่สำหรับ Case
export type Case = {
  caseId: string;
  typeCase: CaseType;
  description: string;
  status: string;
  subject: string;
  hardwareModel?: string;
  serialNumber?: string;
  symptom?: string;
  assignedEngineer?: string;
  openDate: string;
  image?: string;
  imageDescription?: string;
  open_day: string;
  score?: number | null | string; // Existing score property
  scoreTimestamp?: string; // Add scoreTimestamp property

  // เพิ่มฟิลด์ใหม่
  subcompany_id: number; // ใช้สำหรับการค้นหา
  subcompany_name?: string; // ใช้สำหรับแสดงผล
  days?: number;
  [key: string]: any;
};


export type Customer = {
  id: number;
  name: string;
  detail?: string; // แก้ไขให้เป็น optional
  addr: string;
  postcode: string;
  tax_id: string;
  employees: any[];
  company: string;
  subCompanies: any[];
};


export type CaseData = { 
  _id: string; // From MongoDB
  caseId: string; // Normalized ID
  typeCase: CaseType;
  case_owner: string;  subject: string;
  customer_name: string;  issue: string;  open_day?: string;  case_type: CaseType;  
  hardwareModel: string;
  status: string;  description: string; 
  details: string; 
  score?: number | null | string; 
  scoreTimestamp?: string;  addr: string;  address: string;  postcode?: string;  postalCode: string;
  tax_id?: string;  taxNumber: string;  contactName: string; 
  contactPosition: string;
  contactPhone: string;
  contactemail?: string;
  customerName: string;  device_model?: string;  deviceModel: string;  serial_number?: string;  serialNumber: string;  serialNumberts: string;  symptom: string; 
  remark?: string;  request?: string;  
  assignedEngineer: string;
  openDate: string;  closeDate?: string;
  image: string;  imageDescription?: string;

  // RCA / Implement specific fields (often optional until filled)
  problem?: string;
  cause?: string;
  solution?: string;

  // Company/Subcompany related
  companyName?: string; // Normalized parent company name
  subcompany: string; // Normalized subcompany name (might be same as customerName if no parent/child structure)
  subcompany_name?: string; // Raw from API

  days: number; // Calculated or from API
  daysSinceOpen?: number; // Calculated

  // Optional nested details (if used)
  customerDetails?: CustomerDetails; 
  contactPointDetails?: ContactPointDetails;

  // For any other dynamic/unspecified properties
  [key: string]: any; 
};



export interface CaseItem {
  id: string;
  status: string;
  detailsComplete?: boolean;
  subject?: string;
  caseDetails?: {
    typeCase: string;
    symptom?: string;
    hardware_model?: string;
    serial_number?: string;
    remark?: string;
    assigned_engineer?: string;
    request?: string;
    response?: string;
    problem?: string;
    cause?: string;
    solution?: string;
  };
}




const customerData: Customer = {
  id: 1,
  company: "Company Name",
  name: "Customer Name",
  detail: "Customer details",
  addr: "123 Main St",
  postcode: "10001",
  tax_id: "1234567890",
  employees: [
    {
      contact_id: "contact123",
      id: 1,
      name: "Employee Name",
      surname: "Employee Surname",
      position: "Manager",
      contacts: [
        {
          contactType: "email",
          contactValue: "employee@example.com",
          isDefault: true,
        },
        {
          contactType: "telephone",
          contactValue: "123-456-7890",
          isDefault: false,
        },
      ],
    },
  ],
  subCompanies: [],
};
export interface CustomerDetails {
  customer_name: string;
  detail?: string;
  taxNumber: string;
  addr: string;
  postalCode: string;
}

export interface ContactPointDetails {
  contactName: string;
  contactPosition: string;
  contactPhone: string;
  contactEmail?: string; // แก้ไข `contactemail` เป็น CamelCase เพื่อความสอดคล้อง
}

export interface CaseDetails {
  typeCase?: CaseType; // กำหนดเป็น optional
  caseType?: string;
  subject?: string | null;
  hardware_model?: string | null; // รองรับกรณีที่ API ส่งค่ามาเป็น `null`
  serial_number: string;
  symptom?: string; // แก้ไขจาก `symtom` ให้ถูกต้อง
  remark?: string;
  updateInfo?: string;
  request?: string;
  response?: string;
  opened_day?: number; // แก้เป็น `number` เพื่อให้ตรงกับ API response
  assigned_engineer_sid?: string;
  assigned_engineer?: string;
  cause?: string | null; // รองรับ `null` สำหรับ `cause`
  solution?: string | null; // รองรับ `null` สำหรับ `solution`
  status?: string; // เพิ่ม `status` ให้รองรับกรณีที่ API ส่งสถานะเคส
  description:string;
  image:string;
  imageDescription:string;
  problem:string;
}

export type ChildCustomerData = {
  parent_id: string;
  name?: string;             // เดิม
  customer_name?: string;    // ✅ เพิ่มบรรทัดนี้เข้าไป
  detail: string;
  tax_id: string;
  addr: string;
  postcode: string;
};

