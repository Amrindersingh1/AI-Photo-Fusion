import React from 'react';
import { ProcessStepInfo, ProcessStatus } from '../types';
import Spinner from './Spinner';

interface ProcessStepProps {
  step: ProcessStepInfo;
  isLast: boolean;
}

const StatusIcon: React.FC<{ status: ProcessStatus }> = ({ status }) => {
  switch (status) {
    case ProcessStatus.IN_PROGRESS:
      return <Spinner />;
    case ProcessStatus.COMPLETED:
      return (
        <div className="bg-indigo-500 rounded-full h-5 w-5 flex items-center justify-center">
            <svg className="w-3 h-3 text-white" viewBox="0 0 20 20" fill="currentColor">
            <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
            </svg>
        </div>
      );
    case ProcessStatus.FAILED:
      return (
        <div className="bg-red-500 rounded-full h-5 w-5 flex items-center justify-center">
            <svg className="w-3 h-3 text-white"  viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clipRule="evenodd" />
            </svg>
        </div>
      );
    case ProcessStatus.PENDING:
    case ProcessStatus.SKIPPED:
      return <div className={`w-5 h-5 border-2 ${status === ProcessStatus.SKIPPED ? 'border-gray-600' : 'border-gray-500'} rounded-full bg-gray-800`}></div>;
    default:
      return null;
  }
};

const ProcessStatusDisplay: React.FC<ProcessStepProps> = ({ step, isLast }) => {
  const statusColor = {
    [ProcessStatus.PENDING]: 'text-gray-400',
    [ProcessStatus.IN_PROGRESS]: 'text-indigo-400',
    [ProcessStatus.COMPLETED]: 'text-gray-300',
    [ProcessStatus.FAILED]: 'text-red-400',
    [ProcessStatus.SKIPPED]: 'text-gray-500 line-through',
  }[step.status];

  return (
    <div className="relative flex items-start space-x-4">
      <div className="flex items-center flex-col">
          {!isLast && <div className="absolute top-5 left-[9px] w-0.5 h-full bg-gray-700"></div>}
          <div className="z-10">
              <StatusIcon status={step.status} />
          </div>
      </div>
      <div className="flex-1 -mt-1">
        <p className={`font-medium ${statusColor}`}>{step.name}</p>
        {step.details && <p className="text-sm text-gray-500 mt-1 whitespace-pre-wrap">{step.details}</p>}
      </div>
    </div>
  );
};

export default ProcessStatusDisplay;