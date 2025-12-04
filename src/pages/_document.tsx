import Document, { Html, Head, Main, NextScript } from 'next/document';

class MyDocument extends Document {
  render() {
    return (
      <Html>
        <Head>
          {/* ลิงก์ไปยังไฟล์โลโก้ */}
          <link rel="icon" href="/company-logo.png" />
          <meta name="description" content="Simplify IT - Your go-to place for IT solutions and services." />
        </Head>
        <body>
          <Main />
          <NextScript />
        </body>
      </Html>
    );
  }
}

export default MyDocument;
