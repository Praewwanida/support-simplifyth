export type Contact = {
  contactType: string;
  contactValue: string;
  isDefault: boolean;
};

export interface Employee {
  contact_id: string;
  id: string;
  name: string;
  position: string;
  contacts: Contact[];
  email?: string; // เพิ่ม email
  tel?: string; // เพิ่ม tel
}

export interface Customer {
  // id used to be number | string — unify to string for consistent usage across API shapes
  id: string;
  company: string;
  name: string;
  detail?: string;
  addr?: string;
  postcode?: string;
  tax_id?: string;
  employees?: Employee[];
  subCompanies?: Customer[];
}

export type SubCompany = Customer;
