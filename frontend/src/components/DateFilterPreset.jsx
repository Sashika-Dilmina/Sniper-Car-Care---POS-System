import React from 'react';

export const formatLocalYMD = (dateObj) => {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const getPresetDateRange = (preset) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (preset === 'today') {
    const d = formatLocalYMD(today);
    return { startDate: d, endDate: d };
  }
  if (preset === 'yesterday') {
    const y = new Date(today);
    y.setDate(y.getDate() - 1);
    const d = formatLocalYMD(y);
    return { startDate: d, endDate: d };
  }
  if (preset === 'last_7_days') {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { startDate: formatLocalYMD(start), endDate: formatLocalYMD(today) };
  }
  if (preset === 'last_month') {
    const firstOfLastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const lastOfLastMonth = new Date(today.getFullYear(), today.getMonth(), 0);
    return {
      startDate: formatLocalYMD(firstOfLastMonth),
      endDate: formatLocalYMD(lastOfLastMonth),
    };
  }
  if (preset === 'all_time') {
    return { startDate: '', endDate: '' };
  }
  return null;
};

/**
 * Reusable Date Filter Dropdown with Today / Yesterday / Last 7 Days / Last Month / Custom.
 * Shows Start Date & End Date pickers only when "Custom" is selected.
 */
const DateFilterPreset = ({
  preset,
  onPresetChange,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  includeAllTime = false,
  compact = false,
  label = 'Date Filter',
}) => {
  const handleSelectChange = (e) => {
    const nextPreset = e.target.value;
    onPresetChange(nextPreset);
    if (nextPreset !== 'custom') {
      const range = getPresetDateRange(nextPreset);
      if (range) {
        onStartDateChange(range.startDate);
        onEndDateChange(range.endDate);
      }
    }
  };

  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-2 bg-white p-2 border rounded-xl shadow-sm">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-gray-500 uppercase">Period</span>
          <select
            value={preset}
            onChange={handleSelectChange}
            className="px-3 py-1.5 border rounded-lg text-sm font-medium bg-gray-50 focus:bg-white outline-none focus:ring-2 focus:ring-primary-500"
          >
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="last_7_days">Last 7 Days</option>
            <option value="last_month">Last Month</option>
            <option value="custom">Custom</option>
          </select>
        </div>

        {preset === 'custom' ? (
          <>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-500 uppercase">From</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => onStartDateChange(e.target.value)}
                className="px-3 py-1.5 border rounded-lg text-sm bg-gray-50 focus:bg-white outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-gray-500 uppercase">To</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => onEndDateChange(e.target.value)}
                className="px-3 py-1.5 border rounded-lg text-sm bg-gray-50 focus:bg-white outline-none focus:ring-2 focus:ring-primary-500"
              />
            </div>
          </>
        ) : (
          startDate && endDate && (
            <span className="text-xs font-medium text-gray-500 px-2">
              {startDate === endDate ? startDate : `${startDate} to ${endDate}`}
            </span>
          )
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row gap-4 flex-1 items-end">
      <div className="w-full sm:w-52">
        <label className="block text-sm font-medium text-gray-700 mb-2">{label}</label>
        <select
          value={preset}
          onChange={handleSelectChange}
          className="w-full px-4 py-2 border rounded-lg bg-white font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          {includeAllTime && <option value="all_time">All Time</option>}
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          <option value="last_7_days">Last 7 Days</option>
          <option value="last_month">Last Month</option>
          <option value="custom">Custom</option>
        </select>
      </div>

      {preset === 'custom' ? (
        <>
          <div className="flex-1 w-full">
            <label className="block text-sm font-medium text-gray-700 mb-2">Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => onStartDateChange(e.target.value)}
              className="w-full px-4 py-2 border rounded-lg bg-white"
            />
          </div>
          <div className="flex-1 w-full">
            <label className="block text-sm font-medium text-gray-700 mb-2">End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => onEndDateChange(e.target.value)}
              className="w-full px-4 py-2 border rounded-lg bg-white"
            />
          </div>
        </>
      ) : (
        <div className="flex-1 w-full">
          <label className="block text-sm font-medium text-gray-500 mb-2">Selected Range</label>
          <div className="w-full px-4 py-2 border rounded-lg bg-gray-50 text-sm font-semibold text-gray-700">
            {preset === 'all_time'
              ? 'All Time (Current Live Inventory)'
              : startDate && endDate
                ? (startDate === endDate ? startDate : `${startDate} to ${endDate}`)
                : 'Select a date range'}
          </div>
        </div>
      )}
    </div>
  );
};

export default DateFilterPreset;
