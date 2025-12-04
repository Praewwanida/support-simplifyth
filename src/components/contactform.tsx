import React from 'react';
import styles from '../styles/layout.module.css';

type Contact = {
  contactType: string;
  contactValue: string;
  isDefault: boolean;
};

type ErrorType = {
  contactType?: string;
  contactValue?: string;
}[];

type ContactFormProps = {
  contacts: Contact[];
  handleContactChange: (index: number, field: string, value: string) => void;
  handleAddContact: () => void;
  handleRemoveContact: (index: number) => void;
  errors: ErrorType;
  hasSubmitted: boolean; // เพิ่มฟิลด์นี้เพื่อทำการตรวจสอบข้อผิดพลาด
};

const ContactForm: React.FC<ContactFormProps> = ({
  contacts,
  handleContactChange,
  handleAddContact,
  handleRemoveContact,
  errors,
  hasSubmitted // รับค่ามาจาก props
}) => (
  <div>
    {contacts.map((contact, index) => (
      <div key={index} className={styles.contactContainer}>
        <div className={styles.contactInputGroup}>
          <div className={styles.formGroup}>
            <label htmlFor={`contact-type-${index}`}>Contact Type</label>
            <select
              id={`contact-type-${index}`}
              value={contact.contactType}
              onChange={(e) => handleContactChange(index, 'contactType', e.target.value)}
              className={errors && errors[index]?.contactType && hasSubmitted ? styles.inputError : ''}
            >
              <option value="">Select type</option>
              <option value="telephone">Telephone</option>
              <option value="email">Email</option>
            </select>
            {errors && errors[index]?.contactType && hasSubmitted && (
              <span className={styles.errorMessage}>Contact type is required</span>
            )}
          </div>
          <div className={styles.formGroup}>
            <label htmlFor={`contact-value-${index}`}>Contact Value</label>
            <input
              id={`contact-value-${index}`}
              type="text"
              value={contact.contactValue}
              onChange={(e) => handleContactChange(index, 'contactValue', e.target.value)}
              className={errors && errors[index]?.contactValue && hasSubmitted ? styles.inputError : ''}
              placeholder="Contact value"
              required
            />
            {errors && errors[index]?.contactValue && hasSubmitted && (
              <span className={styles.errorMessage}>Contact value is required</span>
            )}
          </div>
          <button type="button" className={styles.removeButton} onClick={() => handleRemoveContact(index)} title="Remove contact">
            <img src="/bin.png" alt="Remove" />
          </button>
        </div>
      </div>
    ))}

    {/* แสดง Default Contact ที่ด้านล่างสุด */}
    <div className={styles.formGroup}>
      <label htmlFor="default-contact">Default Contact</label>
      <input
        id="default-contact"
        type="checkbox"
        checked={contacts.some(contact => contact.isDefault)}
        onChange={(e) => handleContactChange(0, 'isDefault', e.target.checked ? 'true' : 'false')}
      />
    </div>

    <div className={styles.addContactButtonContainer}>
      <button type="button" className={styles.addContactButton} onClick={handleAddContact} title="Add Contact">
        Add Contact
      </button>
    </div>
  </div>
);

export default ContactForm;
