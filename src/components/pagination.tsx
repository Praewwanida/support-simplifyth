import React, { useState, useEffect } from 'react';
import styles from './pagination.module.css';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  onPageChange: (pageNumber: number) => void;
}

interface Customer {
  parent_customer_name: string;
  customer_name: string;
  detail: string;
  tax_id: string;
  addr: string;
  postcode: string;
}

const Pagination: React.FC<PaginationProps> = ({ currentPage, totalPages, onPageChange }) => {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);

  const getPageNumbers = () => {
    const pages = [];
    const maxPageButtons = 5;
    const halfMaxPageButtons = Math.floor(maxPageButtons / 2);

    if (totalPages <= maxPageButtons) {
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i);
      }
    } else {
      if (currentPage <= halfMaxPageButtons) {
        for (let i = 1; i <= maxPageButtons - 1; i++) {
          pages.push(i);
        }
        pages.push('...', totalPages);
      } else if (currentPage >= totalPages - halfMaxPageButtons) {
        pages.push(1, '...');
        for (let i = totalPages - (maxPageButtons - 2); i <= totalPages; i++) {
          pages.push(i);
        }
      } else {
        pages.push(1, '...');
        for (let i = currentPage - 1; i <= currentPage + 1; i++) {
          pages.push(i);
        }
        pages.push('...', totalPages);
      }
    }
    return pages;
  };

  const fetchCustomers = async (pageNumber: number) => {
    setLoading(true);
    try {
      const response = await fetch('https://fastapi.simplifyth.com:8083/get_customerlist', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          customerPage: pageNumber,
          customerPerPage: 10, // ปรับค่าได้ตามต้องการ
        }),
      });
      const data = await response.json();
      if (data.message === 'Success') {
        setCustomers(data.customer_list);
      } else {
        console.error('Failed to fetch customer list');
      }
    } catch (error) {
      console.error('Error fetching customer list:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers(currentPage);
  }, [currentPage]);

  return (
    <div>
      <div className={styles.pagination}>
        {currentPage > 1 && (
          <span onClick={() => onPageChange(currentPage - 1)}>&laquo;</span>
        )}
        {getPageNumbers().map((number, index) => (
          <span
            key={index}
            className={number === currentPage ? styles.active : ''}
            onClick={() => typeof number === 'number' && onPageChange(number)}
          >
            {number}
          </span>
        ))}
        {currentPage < totalPages && (
          <span onClick={() => onPageChange(currentPage + 1)}>&raquo;</span>
        )}
      </div>

      <div>
        {loading ? (
          <p>Loading customers...</p>
        ) : (
          <ul>
            {customers.map((customer, index) => (
              <li key={index}>
                <p>Customer Name: {customer.customer_name}</p>
                <p>Details: {customer.detail}</p>
                <p>Tax ID: {customer.tax_id}</p>
                <p>Address: {customer.addr}</p>
                <p>Postcode: {customer.postcode}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export default Pagination;
