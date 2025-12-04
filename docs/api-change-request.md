สรุปกลาง ๆ
- Frontend คาดว่า /get_parent_customerlist จะคืน parent_customer_list: array ของ parent objects. แต่ปัจจุบัน API คืนเฉพาะ child rows หรือ null → ทำให้ UI ขาดข้อมูล parent fields (detail, tax_id, addr, postcode)
- โปรดแก้ endpoint ให้คืน JSON ตามตัวอย่างด้านล่าง หรือรองรับ keys สำรอง (child_customer_list, child_list, parent_customer_list)

1) GET / POST /get_parent_customerlist
- Request (POST payload example):
{
  "currentPage": 1,
  "queryPerPage": 200,
  "searchString": ""
}
- Minimal successful response (preferred):
{
  "success": true,
  "parent_customer_list": [
    {
      "parent_id": "6881fad6618b7b0ad9f2fc25",
      "customer_name": "บริษัท แม่ ตัวอย่าง",
      "detail": "รายละเอียดบริษัทแม่ (ถ้ามี)",
      "tax_id": "1234567890",
      "addr": "ถนน ตัวอย่าง 1",
      "postcode": "10110",
      "child_customer_list": [
        {
          "customer_id": "689eeee966f26393d3fd7c7a",
          "customer_name": "สาขา A",
          "detail": "รายละเอียดสาขา",
          "tax_id": "0987654321",
          "address": "ที่อยู่สาขา",
          "postcode": "10220",
          "enable": true
        },
        {
          "customer_id": "689ffff966f26393d3fd7c7b",
          "customer_name": "สาขา B",
          "detail": null,
          "tax_id": null,
          "address": null,
          "postcode": null,
          "enable": true
        }
      ]
    }
  ]
}

- Notes:
  - หากไม่มี parent ให้คืน [] (not null).
  - Support legacy aliases: parent_customer_list OR parent_customer_list, child_customer_list OR child_list.
  - HTTP 200 + Content-Type: application/json. success flag helpful.

2) POST /create_child_customer
- Request:
{
  "parent_id": "6881fad6618b7b0ad9f2fc25",
  "name": "สาขา A",
  "detail": "...",
  "tax_id": "...",
  "addr": "...",
  "postcode": "..."
}
- Preferred response (return child_id and optionally parent):
{
  "success": true,
  "child_id": "689eeee966f26393d3fd7c7a",
  "child": {
    "customer_id": "689eeee966f26393d3fd7c7a",
    "customer_name": "สาขา A",
    "parent_id": "6881fad6618b7b0ad9f2fc25",
    "detail": null,
    "tax_id": null,
    "address": null,
    "postcode": null
  },
  "parent": {
    "parent_id": "6881fad6618b7b0ad9f2fc25",
    "customer_name": "บริษัท แม่ ตัวอย่าง",
    "child_customer_list": [ /* updated list */ ]
  }
}
- If returning full parent is not possible, at minimum return child_id and child object.

3) POST /add_contactpoint
- Request body (frontend will send exactly this shape):
{
  "id": "child_customer_id",   // child id (required)
  "name": "ชื่อผู้ติดต่อ",
  "position": "ตำแหน่ง",
  "contacts": [
    { "contactType": "Email", "contactValue": "a@b.com", "isDefault": true },
    { "contactType": "Telephone", "contactValue": "0812345678", "isDefault": false }
  ]
}
- Preferred response:
{
  "success": true,
  "contact_id": "cpt-123",          // id of created contact point
  "contact_list": [                 // authoritative list for that child (latest)
    {
      "contact_id": "cpt-123",
      "name": "ชื่อผู้ติดต่อ",
      "position": "ตำแหน่ง",
      "contacts": [
        { "contactType": "Email", "contactValue": "a@b.com", "isDefault": true },
        { "contactType": "Telephone", "contactValue": "0812345678", "isDefault": false }
      ]
    },
    ...
  ]
}
- If returning full contact_list is not possible, at minimum return contact_id and success=true so frontend can call GET /get_contact_list/{childId}.

4) GET /get_contact_list/{childId}
- Should return an array of contact-point objects (or wrapper):
[
  {
    "contact_id": "cpt-123",
    "name": "ชื่อผู้ติดต่อ",
    "position": "ตำแหน่ง",
    "contacts": [
      { "contactType": "Email", "contactValue": "a@b.com", "isDefault": true },
      ...
    ]
  }
]

Field name conventions (important)
- parent keys: parent_id, customer_name, detail, tax_id, addr (or address), postcode
- child keys: customer_id, customer_name, detail, tax_id, address/addr, postcode, enable
- contact keys: contact_id, name, position, contacts[] where each contact has contactType, contactValue, isDefault

Errors / edge cases
- On failure return HTTP 4xx/5xx with JSON { "success": false, "message": "..." } or at least non-200 status and body string.
- Avoid returning null as root — return [] or {}.

Minimal copy-paste message to backend
- “Please update /get_parent_customerlist to always return parent_customer_list: array. Each parent must include child_customer_list array. Example response (see attached). Also update /create_child_customer to return child_id and ideally updated parent object, and update /add_contactpoint to return contact_id and contact_list (authoritative). Keep keys: parent_id, customer_id, contact_id. Return HTTP 200 JSON and avoid null root.”

--- End of document
