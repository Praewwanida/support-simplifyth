import React, { useState, useEffect } from 'react';
import styles from '../styles/layout.module.css';

type Contact = {
  type: string;
  value: string;
};

type CustomerFormProps = {
  onSave: (customer: any) => void;
  customer?: any;
  contacts?: Contact[];
  closePopup: () => void;
};

const CustomerForm: React.FC<CustomerFormProps> = ({
  onSave,
  customer,
  contacts = [{ type: '', value: '' }],
  closePopup
}) => {
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    details: '',
    address: '',
    postalCode: '',
    taxNumber: '',
    contacts: contacts
  });

  const [contactList, setContactList] = useState<Contact[]>(contacts);

  useEffect(() => {
    if (customer) {
      setNewCustomer(customer);
      setContactList(customer.contacts);
    }
  }, [customer]);

  const handleAddContact = () => {
    setContactList([...contactList, { type: '', value: '' }]);
  };

  const handleRemoveContact = (index: number) => {
    const updatedContacts = contactList.filter((_, i) => i !== index);
    setContactList(updatedContacts);
  };

  const handleContactChange = (index: number, field: string, value: string) => {
    const updatedContacts = contactList.map((contact, i) =>
      i === index ? { ...contact, [field]: value } : contact
    );
    setContactList(updatedContacts);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>, field: string) => {
    setNewCustomer({ ...newCustomer, [field]: e.target.value });
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    onSave({ ...newCustomer, contacts: contactList });
    closePopup();
  };

  return (
    <div className={styles.formContainer}>
      <form onSubmit={handleSubmit}>
        <input
          type="text"
          placeholder="ชื่อลูกค้า"
          value={newCustomer.name}
          onChange={(e) => handleInputChange(e, 'name')}
          required
        />
        <input
          type="text"
          placeholder="รายละเอียด"
          value={newCustomer.details}
          onChange={(e) => handleInputChange(e, 'details')}
          required
        />
        <input
          type="text"
          placeholder="เลขที่ภาษี"
          value={newCustomer.taxNumber}
          onChange={(e) => handleInputChange(e, 'taxNumber')}
          required
        />
        {contactList.map((contact, index) => (
          <div key={index} className={styles.contactContainer}>
            <select
              value={contact.type}
              onChange={(e) => handleContactChange(index, 'type', e.target.value)}
            >
              <option value="telephone">Telephone</option>
              <option value="email">Email</option>
              <option value="website">Website</option>
              <option value="line">Line</option>
              <option value="facebook">Facebook</option>
            </select>
            <input
              type="text"
              placeholder="Contact"
              value={contact.value}
              onChange={(e) => handleContactChange(index, 'value', e.target.value)}
              required
            />
            <button type="button" className={styles.removeButton} onClick={() => handleRemoveContact(index)} title="Remove Contact">
              <img src="/bin.png" alt="Remove" />
            </button>
          </div>
        ))}
        <button type="button" className={styles.addContactButton} onClick={handleAddContact} title="Add Contact">Add Contact</button>
        <input
          type="text"
          placeholder="รหัสไปรษณีย์"
          value={newCustomer.postalCode}
          onChange={(e) => handleInputChange(e, 'postalCode')}
          required
        />
        <input
          type="text"
          placeholder="กรอกรายละเอียดที่อยู่เพิ่มเติม"
          value={newCustomer.address}
          onChange={(e) => handleInputChange(e, 'address')}
          required
        />
        <button type="submit" className={styles.createButton}>Create</button>
      </form>
    </div>
  );
};

export default CustomerForm;
