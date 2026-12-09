const formatter = new Intl.DateTimeFormat('en-KE', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  hour12: false, timeZone: 'Africa/Nairobi',
});
export const when = (value) => (value ? formatter.format(new Date(value)) : '');

/** Value for <input type="datetime-local">, in the device's own time zone. */
export const localInput = (value) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

export const STATUS = {
  booked: 'Booked, not yet at the office',
  received: 'At the office',
  loaded: 'Loaded on the vehicle',
  in_transit: 'On the road',
  arrived: 'Ready for collection',
  collected: 'Collected',
  cancelled: 'Cancelled',
};

export const TRIP_STATUS = {
  scheduled: 'Not yet left', in_transit: 'On the road', arrived: 'Arrived', cancelled: 'Cancelled',
};

export const TOWNS = ['Nairobi', 'Mombasa', 'Kisumu', 'Nakuru', 'Eldoret', 'Thika', 'Nyeri', 'Meru',
  'Embu', 'Machakos', 'Naivasha', 'Kericho', 'Kakamega', 'Kisii', 'Kitale', 'Malindi', 'Nanyuki', 'Voi'];
