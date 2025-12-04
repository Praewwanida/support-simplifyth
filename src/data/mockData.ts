import { Customer } from '../components/types'; // เส้นทางที่ถูกต้องในการนำเข้าโมดูล

export const mockCustomers: Customer[] = [
  {
    id: 1,
    name: 'Customer A',
    detail: 'Leading provider of tech solutions', // เปลี่ยนจาก details เป็น detail
    addr: '1234 Main St, Anytown, USA', // เปลี่ยนจาก address เป็น addr
    postcode: '10110', // เปลี่ยนจาก postalCode เป็น postcode
    tax_id: '1234567890', // เปลี่ยนจาก taxNumber เป็น tax_id
    employees: [
      {
        id: 1,
        name: 'John Doe',
        position: 'IT Manager',
        contacts: [
          {
            contactType: 'email',
            contactValue: 'john.doe@example.com',
            isDefault: true,
          },
        ],
      },
    ],
    company: 'ABC Company',
    subCompanies: [],
  },
  {
    id: 2,
    name: 'Customer B',
    detail: 'A medium-sized manufacturing company',
    addr: '5678 Industrial Ave, Anytown, USA',
    postcode: '20220',
    tax_id: '9876543210',
    employees: [
      {
        id: 2,
        name: 'Jane Smith',
        position: 'CIO',
        contacts: [
          {
            contactType: 'phone',
            contactValue: '555-1234',
            isDefault: true,
          },
        ],
      },
    ],
    company: 'XYZ Manufacturing',
    subCompanies: [],
  },
];

export default mockCustomers;
