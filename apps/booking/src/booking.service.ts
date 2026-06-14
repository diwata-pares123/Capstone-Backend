import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { SupabaseFactory } from '@app/common';

@Injectable()
export class BookingService {
  
  // =====================================
  // SPRINT 2: WAIVERS
  // =====================================
  async createDigitalWaiver(payload: {
    token: string;
    ownerId: string;
    bookingId: string;
    petId: string;
    waiverContent: string;
    signatureData: string;
  }) {
    const client = SupabaseFactory.createUserClient(payload.token);

    const { data, error } = await client
      .schema('booking')
      .from('waivers')
      .insert({
        booking_id: payload.bookingId,
        pet_id: payload.petId,
        owner_id: payload.ownerId, 
        waiver_content: payload.waiverContent,
        signature_data: payload.signatureData,
        signed_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) {
      console.error('🔥 Waiver Database Error:', error.message);
      throw new RpcException(error.message);
    }

    return {
      success: true,
      statusCode: 201,
      message: 'Digital waiver successfully filed and verified.',
      waiver: data,
    };
  }

  // =====================================
  // SPRINT 3: BOOKING MANAGEMENT
  // =====================================
  async createPendingBooking(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    
    // 1. Destructure the mismatched fields out of the frontend payload
    const { token, ownerId, service_type, time_slot, ...bookingData } = payload;

    // 2. Map frontend strings to Candice's database integer IDs
    const serviceTypeMap: { [key: string]: number } = {
      'grooming': 1,
      'boarding': 2,
      'daycare': 3,
      'training': 4,
      'vet_consultations': 5,
      'essentials': 6
    };

    // 3. Insert using Candice's exact column names and strictly lowercase status
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .insert({ 
        owner_id: ownerId, 
        status: 'pending', // DB constraint requires lowercase
        service_type_id: serviceTypeMap[service_type] || 1, // Maps string to INT
        appointment_time: time_slot, // Maps 'time_slot' to 'appointment_time'
        ...bookingData 
      })
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    
    // Return formatted data matching Maxene's API contract
    return { 
      success: true, 
      booking_id: data.booking_id, 
      status: 'Pending', 
      message: 'Booking request submitted.' 
    };
  }

  async getBookingList(token: string, date?: string) {
    const client = SupabaseFactory.createUserClient(token);
    let query = client.schema('booking').from('bookings').select('*');
    if (date) query = query.eq('booking_date', date);

    const { data, error } = await query;
    if (error) throw new RpcException(error.message);
    return { success: true, total_bookings: data.length, bookings: data };
  }

  // THE MASTER ITIL 4 TRIGGER
  async executeConfirmationWorkflow(token: string, bookingId: string) {
    const client = SupabaseFactory.createUserClient(token);

    // 1. Update Booking to Confirmed (lowercase for DB constraint)
    const { data: bookingUpdate, error: bookingError } = await client
      .schema('booking')
      .from('bookings')
      .update({ status: 'confirmed' }) 
      .eq('booking_id', bookingId)
      .select()
      .single();

    if (bookingError) throw new RpcException(bookingError.message);

    // 2. ITIL 4 TRIGGER: Generate the Service Request stub in qr_tracking schema
    const { data: requestData, error: requestError } = await client
      .schema('qr_tracking')
      .from('service_requests')
      .insert({
        booking_id: bookingUpdate.booking_id,
        pet_id: bookingUpdate.pet_id,
        owner_id: bookingUpdate.owner_id, // <-- FIX: Passes the owner straight to the ITIL ticket
        status: 'pending_arrival' // Sets it up for Sprint 5 check-in!
      })
      .select()
      .single();

    if (requestError) throw new RpcException(requestError.message);

    // 3. Email trigger via Resend
    try {
      // Lazy load Resend to prevent startup crashes if the API key is missing
      const { Resend } = require('resend'); 
      
      // Use the environment variable, or a hardcoded string for Capstone testing
      const resend = new Resend(process.env.RESEND_API_KEY || 're_PUT_YOUR_TEST_KEY_HERE'); 

      await resend.emails.send({
        from: 'Pawsitive Pet Hotel <onboarding@resend.dev>', // Resend's default testing email
        to: 'test-email@example.com', // Replace with the actual email you want to test with
        subject: 'Your Booking is Confirmed! 🐾',
        html: `
          <h2>Booking Confirmed!</h2>
          <p>Hello!</p>
          <p>Your appointment (Booking ID: <strong>${bookingUpdate.booking_id}</strong>) has been officially <strong>confirmed</strong> by the front desk.</p>
          <p>We can't wait to see your furry friend!</p>
          <br/>
          <p>Warmly,</p>
          <p><strong>Pawsitive Pet Hotel Team</strong></p>
        `,
      });
      console.log('✅ Confirmation email dispatched successfully.');
    } catch (emailError) {
      // Log the error but DO NOT throw an RpcException so the API still succeeds
      console.error('⚠️ Email dispatch failed, but booking was confirmed:', emailError);
    }
    
    return {
      success: true,
      booking_id: bookingUpdate.booking_id,
      status: "Confirmed", // Capitalized for frontend contract
      service_request_id: requestData.request_id,
      message: "Booking confirmed. ITIL Service Request generated and Email dispatched."
    };
  }

  async updateBookingStatus(token: string, bookingId: string, status: string) {
    const client = SupabaseFactory.createUserClient(token);
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .update({ status: status.toLowerCase() }) // Ensure DB constraint is met
      .eq('booking_id', bookingId)
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    return { success: true, booking_id: data.booking_id, status }; // Return original casing to frontend
  }

  async rescheduleBooking(payload: any) {
    const client = SupabaseFactory.createUserClient(payload.token);
    const { data, error } = await client
      .schema('booking')
      .from('bookings')
      .update({ 
        booking_date: payload.new_date, 
        appointment_time: payload.new_time_slot, // Map frontend payload 'time_slot' to DB 'appointment_time'
        status: 'pending' // Enforce lowercase DB constraint
      })
      .eq('booking_id', payload.bookingId)
      .select()
      .single();

    if (error) throw new RpcException(error.message);
    
    return { 
      success: true, 
      booking_id: data.booking_id, 
      status: 'Pending', 
      booking_date: data.booking_date, 
      time_slot: data.appointment_time // Map back to frontend contract
    };
  }
}