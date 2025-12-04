import React from 'react';
import styles from '../styles/layout.module.css';

type Contact = {
  contactType: string;
  contactValue: string;
  isDefault: boolean;
};

type Employee = {
  name: string;
  position: string;
  contacts: Contact[];
};

type SubCompany = {
  id: number;
  name: string;
  detail: string;
  addr: string;
  postcode: string;
  tax_id: string;
  employees: Employee[];
};

type Customer = {
  id: number;
  name: string;
  detail: string;
  addr: string;
  postcode: string;
  tax_id: string;
  employees: Employee[];
  company: string;
  subCompanies: SubCompany[];
};

type DisplayPopupProps = {
  customers: Customer[];
  employees?: Employee[]; // เพิ่ม `?` เพื่อให้เป็น optional
  subCustomerName?: string;
  onClose: () => void;
  onEdit: () => void;
  onConfirm: () => void;
};

const DisplayPopup: React.FC<DisplayPopupProps> = ({ customers }) => (
  <div className={styles.popupOverlay}>
    {customers.map((customer) => (
      <div key={customer.id} className={styles.popup}>
        {/* Display Parent Company */}
        <h2><strong>{customer.company || 'Unnamed Company'}</strong></h2>
        <div className={styles.detailContainer}>
          <div className={styles.companyDetails}>
            <div className={styles.detailItem}>
              <span className={styles.detailLabel}>Name:</span>
              <span>{customer.name}</span>
            </div>
            <div className={styles.detailItem}>
              <span className={styles.detailLabel}>Details:</span>
              <span>{customer.detail}</span>
            </div>
            <div className={styles.detailItem}>
              <span className={styles.detailLabel}>Tax Number:</span>
              <span>{customer.tax_id}</span>
            </div>
            <div className={styles.detailItem}>
              <span className={styles.detailLabel}>Address:</span>
              <span>{customer.addr}</span>
            </div>
            <div className={styles.detailItem}>
              <span className={styles.detailLabel}>Postcode:</span>
              <span>{customer.postcode}</span>
            </div>
          </div>
        </div>

        {/* Display SubCompanies */}
        {customer.subCompanies.map((subCompany) => (
          <div key={subCompany.id} className={styles.subCompanyContainer}>
            <h3>{subCompany.name}</h3>
            <div className={styles.subCompanyDetails}>
              <div className={styles.detailItem}>
                <span className={styles.detailLabel}>Name:</span>
                <span>{subCompany.name}</span>
              </div>
              <div className={styles.detailItem}>
                <span className={styles.detailLabel}>Details:</span>
                <span>{subCompany.detail}</span>
              </div>
              <div className={styles.detailItem}>
                <span className={styles.detailLabel}>Tax Number:</span>
                <span>{subCompany.tax_id}</span>
              </div>
              <div className={styles.detailItem}>
                <span className={styles.detailLabel}>Address:</span>
                <span>{subCompany.addr}</span>
              </div>
              <div className={styles.detailItem}>
                <span className={styles.detailLabel}>Postcode:</span>
                <span>{subCompany.postcode}</span>
              </div>

              {/* Display Contact Points */}
              <div className={styles.employeeContainer}>
                {subCompany.employees.length > 0 ? (
                  subCompany.employees.map((employee, empIndex) => (
                    <div key={empIndex} className={styles.employeeDetails}>
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>Employee Name:</span>
                        <span>{employee.name}</span>
                      </div>
                      <div className={styles.detailItem}>
                        <span className={styles.detailLabel}>Position:</span>
                        <span>{employee.position}</span>
                      </div>
                      {employee.contacts.map((contact, contactIndex) => (
                        <div key={contactIndex} className={styles.detailItem}>
                          <span className={styles.detailLabel}>{contact.contactType}:</span>
                          <span>{contact.contactValue}</span>
                          {contact.isDefault && <span> (Default)</span>}
                        </div>
                      ))}
                    </div>
                  ))
                ) : (
                  <div>No employees available</div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    ))}
  </div>
);

export default DisplayPopup;
