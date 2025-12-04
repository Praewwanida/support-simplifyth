const express = require('express');
const app = express();
const port = 3001;

let customers = [
  {
    id: 1,
    name: "Customer name 1",
    details: "Details 1",
    address: "Address 1",
    province: "Bangkok",
    district: "District 1",
    subdistrict: "Subdistrict 1",
    postalCode: "10000",
    taxNumber: "1234567890",
    contacts: [{ type: "telephone", value: "0801234567" }]
  },
  {
    id: 2,
    name: "Customer name 2",
    details: "Details 2",
    address: "Address 2",
    province: "Bangkok",
    district: "District 2",
    subdistrict: "Subdistrict 2",
    postalCode: "10100",
    taxNumber: "0987654321",
    contacts: [{ type: "email", value: "customer2@example.com" }]
  }
];

app.use(express.json());

app.get('/api/customers', (req, res) => {
  res.json(customers);
});

app.post('/api/customers', (req, res) => {
  const newCustomer = { ...req.body, id: customers.length + 1 };
  customers.push(newCustomer);
  res.json(newCustomer);
});

app.listen(port, () => {
  console.log(`Server is running on http://localhost:${port}`);
});
