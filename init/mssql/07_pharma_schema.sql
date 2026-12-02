-- Pharma Agent Database Schema (MSSQL), the client's schema as shared ("Copy of Schema.xlsx").
-- Column names and types are theirs, so their real extracts can later load unchanged.
-- One deliberate change: HCPDatabase.[Employee Name] is datetime in the sheet, which cannot
-- hold a name, so it is nvarchar(255) like the other name columns.
-- Run by init/pharma_seed.js, which creates the database and then these tables.

IF OBJECT_ID('dbo.InvoiceWiseData') IS NOT NULL DROP TABLE dbo.InvoiceWiseData;
IF OBJECT_ID('dbo.FieldForceSales') IS NOT NULL DROP TABLE dbo.FieldForceSales;
IF OBJECT_ID('dbo.HCPDatabase') IS NOT NULL DROP TABLE dbo.HCPDatabase;
IF OBJECT_ID('dbo.CallData') IS NOT NULL DROP TABLE dbo.CallData;
IF OBJECT_ID('dbo.HRMS') IS NOT NULL DROP TABLE dbo.HRMS;
IF OBJECT_ID('dbo.FinishedGoods') IS NOT NULL DROP TABLE dbo.FinishedGoods;
IF OBJECT_ID('dbo.SecondaryStock') IS NOT NULL DROP TABLE dbo.SecondaryStock;

-- Transactional level data: one row per invoice line.
CREATE TABLE dbo.InvoiceWiseData (
  DBUEmpCode varchar(300), DBUName varchar(300), DBUTCode varchar(300),
  GMEmpCode varchar(300), GMName varchar(300), GMTCode varchar(300),
  BUMEmpCode varchar(300), BUMName varchar(300), BUMTCode varchar(300),
  PMMEmpCode varchar(300), PMMName varchar(300), PMMTCode varchar(300),
  RBMEmpCode varchar(300), RBMName varchar(300), RBMTCode varchar(300),
  FTMEmpCode varchar(300), FTMName varchar(300), FTMTCode varchar(300),
  SMEmpCode varchar(300), SMName varchar(300), SMTCode varchar(300),
  DSMEmpCode varchar(300), DSMName varchar(300), DSMTCode varchar(300),
  MIROEmpCode varchar(300), MIROName varchar(300), MIROTCode varchar(300),
  Team varchar(300),
  ZoneName varchar(300), RegionName varchar(300), BasetownName varchar(300),
  ProductReferenceId varchar(300), ProductName varchar(300), BrandName varchar(300),
  ELMG varchar(300),
  DistributorCode varchar(300), DistributorName varchar(300),
  BrickCode varchar(300), BrickName varchar(300),
  CustomerCode varchar(300), ChemistName varchar(300), CustomerType varchar(300),
  InvoiceNumber varchar(300), TransactionType varchar(300), BatchNumber varchar(300),
  TradePrice float,
  InvoiceDate varchar(9),
  SaleUnits float, SaleValue float, ReturnUnits float, ReturnValue float,
  Bonus float, Discount float,
  Division varchar(300), BrickType varchar(300)
);

-- Field force secondary sales: achievement vs target per MIRO, product, pharmacy type and month.
CREATE TABLE dbo.FieldForceSales (
  ZoneName nvarchar(MAX), RegionName nvarchar(MAX), BasetownName nvarchar(MAX),
  SMEmpCode nvarchar(MAX), SMName nvarchar(MAX), SMTCode nvarchar(MAX),
  DSMEmpCode nvarchar(MAX), DSMName nvarchar(MAX), DSMTCode nvarchar(MAX),
  MIROEmpCode nvarchar(MAX), MIROName nvarchar(MAX), MIROTCode nvarchar(MAX),
  Division nvarchar(MAX), DBU nvarchar(MAX), Team nvarchar(MAX),
  BrandName nvarchar(MAX), ELMG nvarchar(MAX),
  ProductReferenceId nvarchar(MAX), ProductName nvarchar(MAX),
  CustomerType nvarchar(MAX),
  [Month] nvarchar(MAX),
  SaleUnits money, SaleValue money, TargetUnits money, TargetValues money,
  DerivedSaleUnits money, DerivedSaleValues money
);

-- Doctor database.
CREATE TABLE dbo.HCPDatabase (
  [Emp# ID] float, [Employee Name] nvarchar(255),
  Team nvarchar(255), Zone nvarchar(255), Region nvarchar(255), City nvarchar(255),
  [Distributor Code] nvarchar(255), [Distributor Name] nvarchar(255),
  [Brick Code] nvarchar(255), [Brick Name] nvarchar(255),
  [T# Code] nvarchar(255),
  [Doctor ID] nvarchar(255), [Doctor Name] nvarchar(255),
  Qualification nvarchar(255), Specialty nvarchar(255), Gender nvarchar(255),
  Frequency nvarchar(255), Location nvarchar(255), Address nvarchar(255), Grade nvarchar(255)
);

-- Calls: doctor and chemist visits, with joint-call companions.
CREATE TABLE dbo.CallData (
  [Call ID] float, [Date] datetime,
  [Start Time] nvarchar(255), [End Time] nvarchar(255), Duration nvarchar(255),
  [T# Code] nvarchar(255), [Emp# ID] nvarchar(255), [Employee Name] nvarchar(255),
  [Designation Name] nvarchar(255),
  Zone nvarchar(255), Region nvarchar(255), [Employee BaseTown] nvarchar(255), Team nvarchar(255),
  Status nvarchar(255), [Event Status] nvarchar(255), [Event Type] nvarchar(255), [Meeting Type] nvarchar(255),
  [Doctor ID] nvarchar(255), [Doctor Name] nvarchar(255), Specialty nvarchar(255), Grade nvarchar(255),
  [Hospital / Clinic Name] nvarchar(255),
  [Brick Code] nvarchar(255), [Brick Name] nvarchar(255),
  Shift nvarchar(255), [Product Name - Focus] nvarchar(255),
  [Chemist ID] nvarchar(255), [Chemist Code] nvarchar(255), [Chemist Name] nvarchar(255),
  [Chemist Address] nvarchar(255), [Chemist Brick Name] nvarchar(255),
  [Distributor Code] float, [Distributor Name] nvarchar(255),
  [Accompnied By MIRO] nvarchar(255), [Accompnied By DSM] nvarchar(255), [Accompnied By SM] nvarchar(255),
  [Accompnied By FTM] nvarchar(255), [Accompnied By RBM] nvarchar(255), [Accompnied By PM] nvarchar(255),
  [Accompnied By BUM] nvarchar(255), [Accompnied By GM] nvarchar(255), [Accompnied By DBU] nvarchar(255),
  [Accompnied By CCO] nvarchar(255), [Accompnied By COO] nvarchar(255)
);

-- Employees from the HR management system.
CREATE TABLE dbo.HRMS (
  emp_id int, emp_name nvarchar(255),
  appt_date date, confirm_date date,
  emp_grade_code nvarchar(50), emp_grade nvarchar(50),
  emp_division nvarchar(255), emp_department nvarchar(255), emp_subdepartment nvarchar(255),
  emp_unit nvarchar(255),
  emp_locationcategory nvarchar(255), emp_locationsubcategory nvarchar(255), emp_location nvarchar(255),
  emp_designation nvarchar(255),
  emp_officialemailaddress nvarchar(255), emp_personalemailaddress nvarchar(255),
  employeestatus nvarchar(50)
);

-- Stock in the company warehouses, by lot.
CREATE TABLE dbo.FinishedGoods (
  organization_name nvarchar(MAX), country_id nvarchar(MAX), country nvarchar(MAX),
  subinventory_code nvarchar(MAX), concatenated_segments nvarchar(MAX), item_name nvarchar(MAX),
  business_group nvarchar(MAX), lot_number nvarchar(MAX), uom nvarchar(MAX),
  batch_price money, tp money, unit_per_case money, qty money,
  mfg_date datetime, expiration_date datetime,
  remaining_shelf_life money, total_product_life_days money,
  total_qty money, total_so_issue money, remaining_days money,
  remain_per nvarchar(MAX)
);

-- Closing inventory at distributors, per month end.
CREATE TABLE dbo.SecondaryStock (
  ClosingDate date,
  Zone nvarchar(MAX), District nvarchar(MAX), City nvarchar(MAX),
  DistributorCode nvarchar(MAX), [Distributor ERP] nvarchar(MAX), DistributorName nvarchar(MAX),
  DBU nvarchar(MAX), TeamName nvarchar(MAX), BrandName nvarchar(MAX), ELMG nvarchar(MAX),
  ERPID nvarchar(MAX), ProductName nvarchar(MAX), ProductType nvarchar(MAX), Division nvarchar(MAX),
  Batch nvarchar(MAX), ExpiryDate date,
  StockUnits money, StockValue money
);
