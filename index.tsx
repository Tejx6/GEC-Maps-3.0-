
import React from 'react';
import ReactDOM from 'react-dom/client';
import Root from './App'; // CORRECTED: Import the 'Root' component which contains the Router

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <Root /> 
  </React.StrictMode>
);
