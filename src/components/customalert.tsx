import React from 'react';
import styles from '../styles/custom_alert.module.css';

type CustomAlertProps = {
  message: string;
  onClose: () => void;
};

const CustomAlert: React.FC<CustomAlertProps> = ({ message, onClose }) => {
  return (
    <div className={styles.alert}>
      <span className={styles.closebtn} onClick={onClose}>&times;</span>
      {message}
    </div>
  );
};

export default CustomAlert;
