export interface Contact {
  contactType: string;
  contactValue: string;
  isDefault: boolean;
  id?: string;
}

export interface Employee {
  contact_id?: string;
  id: string; // Reverted to string
  name: string;
  position: string;
  contacts: Contact[];
  tel?: string; // เพิ่ม tel
  email?: string; // เพิ่ม email
}

export interface Customer {
  id: number;
  company: string;
  name: string;
  detail: string;
  addr: string;
  postcode: string;
  tax_id: string;
  employees: Employee[];
  subCompanies: Customer[];
  type?: 'parent' | 'child' | string;
}
